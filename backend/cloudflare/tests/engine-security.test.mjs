import {createRequire} from 'node:module';
import test from 'node:test';
const require=createRequire(import.meta.url);
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');const {IDBFactory}=require('fake-indexeddb');const Engine=require('../../../sync-core.js');
function vault(){const c={indexedDB:new IDBFactory(),crypto:require('crypto').webcrypto,TextEncoder,TextDecoder,Uint8Array,JSON,Error,btoa,atob};vm.createContext(c);vm.runInContext(fs.readFileSync('../../vault.js','utf8'),c);return c.PrivateVault}
const empty={records:[],contracts:[]},password='Test-Only-Password-123';
test('vault sync conflicts, account binding, locked writes, tamper and stale acknowledgements',async()=>{let cloud=null,requests=[];const remote={meta:async()=>cloud&&{version:cloud.version},get:async()=>structuredClone(cloud),put:async(expected,payload)=>{assert.equal(expected,cloud?.version||0);requests.push(JSON.stringify(payload));cloud={version:expected+1,payload:structuredClone(payload)};return cloud.version}};
function device(v){let state=structuredClone(empty);return {v,get state(){return state},set state(s){state=s},engine:new Engine({vault:v,owner:'project#userA',remote,hooks:{current:()=>state,validate:s=>s,isEditing:()=>false,apply:s=>state=s,merge:(a,b)=>({records:[...a.records,...b.records],contracts:[...a.contracts,...b.contracts]})}})}}
const a=device(vault()),b=device(vault());a.state={records:[{name:'虚构私密合同甲'}],contracts:[{text:'虚构证件123456789'}]};await a.v.unlock(password,a.state);assert.equal((await a.engine.tick()).status,'synced');assert(!requests.join('').includes('虚构'));assert.deepEqual(Object.keys(cloud.payload).sort(),['cipher','format','iv','salt']);
assert.equal((await b.engine.tick()).status,'connect');await assert.rejects(()=>b.engine.connect('wrong'));assert.equal(await b.v.read(),undefined);await b.engine.connect(password);assert.equal(b.state.records[0].name,'虚构私密合同甲');
a.state.records.push({name:'电脑新增'});await a.v.persist(a.state);await a.engine.tick();await b.engine.tick();assert.equal(b.state.records.length,2);
a.state.records.push({name:'电脑离线修改'});b.state.records.push({name:'手机离线修改'});await a.v.persist(a.state);await b.v.persist(b.state);await a.engine.tick();const before=await b.v.read();assert.equal((await b.engine.tick()).status,'conflict');assert.equal((await b.v.read()).revision,before.revision);await b.engine.connect(password);await b.engine.tick();await a.engine.tick();assert(a.state.records.some(r=>r.name==='电脑离线修改'));assert(a.state.records.some(r=>r.name==='手机离线修改'));
const wrongAccount=new Engine({vault:a.v,owner:'project#userB',remote,hooks:{}});await assert.rejects(()=>wrongAccount.tick(),/另一个账号/);
let snapshot=await a.v.read();await a.v.persist(a.state);await a.v.acknowledge('project#userA',snapshot.sync.version,snapshot.revision);assert.notEqual((await a.v.read()).revision,(await a.v.read()).sync.cleanRevision);
const tampered=structuredClone(cloud.payload);tampered.cipher='AAAA'+tampered.cipher.slice(4);const revision=(await a.v.read()).revision;await assert.rejects(()=>a.v.receive(tampered,{owner:'project#userA',version:cloud.version,password,expectedRevision:revision,transform:s=>s}));assert.equal((await a.v.read()).revision,revision);
a.v.lock();await assert.rejects(()=>a.v.persist(a.state));assert.equal((await a.engine.tick()).status,'locked');
console.log('PASS: 两台隔离设备、首次连接、自动同步、密文请求、错误密码不写入、冲突不覆盖、合并、账号绑定、上传确认不抹掉新修改、篡改拒绝、锁定保护');
});
