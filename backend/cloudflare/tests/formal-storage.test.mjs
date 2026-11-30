import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
test('formal ciphertext chunk storage: >2 MB, immutable, isolated, atomic commit, retry',async()=>{
 const bundle=await build({entryPoints:['tests/storage-harness.mjs'],bundle:true,write:false,format:'esm'});
 const worker=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-11-30',d1Databases:{DB:'formal-storage'}}));
 try{
  const db=await worker.getD1Database('DB');await db.exec((await fs.readFile('migrations/0001_sync.sql','utf8')).replaceAll('\n',' ').replace(/--[^]*?PRAGMA/,'PRAGMA'));
  for(const id of ['a','b']){await db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)').bind(id,id,'test','test',Date.now()).run();await db.prepare('INSERT INTO vaults(user_id) VALUES(?)').bind(id).run()}
  const context=vm.createContext({fetch:async(url,opts)=>worker.dispatchFetch(url,{...opts,headers:{...opts.headers,'x-test-user':'a'}})});
  vm.runInContext(await fs.readFile('../../sync-remote.js','utf8'),context);
  const remote=new context.CloudflareRemote({base:'https://test.local',token:'test'});
  assert.equal(await remote.meta(),null);
  const payload={format:1,salt:Buffer.alloc(16,1).toString('base64'),iv:Buffer.alloc(12,2).toString('base64'),cipher:Buffer.alloc(2200000,3).toString('base64')};
  assert.equal(await remote.put(0,payload),1);
  let snapshot=await remote.get();assert.equal(snapshot.payload.cipher,payload.cipher);assert.equal(snapshot.version,1);
  const head=await remote.meta();
  assert.equal((await worker.dispatchFetch('https://test.local/api/uploads/'+head.id,{headers:{'x-test-user':'b'}})).status,404);
  await assert.rejects(()=>remote.request('/api/uploads/'+head.id+'/0','PUT',{cipher:'A'.repeat(131072)}),/不同/);
  const upload=await remote.request('/api/uploads','POST',{format:1,salt:payload.salt,iv:payload.iv,size:24});
  await assert.rejects(()=>remote.request('/api/uploads/'+upload.id+'/commit','POST',{expectedVersion:1}),/完整/);
  assert.equal((await remote.get()).payload.cipher,payload.cipher);
  await remote.request('/api/uploads/'+upload.id+'/0','PUT',{cipher:'A'.repeat(24)});
  assert.equal((await remote.request('/api/uploads/'+upload.id+'/commit','POST',{expectedVersion:1})).version,2);
  assert.equal((await remote.request('/api/uploads/'+upload.id+'/commit','POST',{expectedVersion:1})).version,2);
  await assert.rejects(()=>remote.request('/api/uploads/'+head.id+'/commit','POST',{expectedVersion:2}),/另一台/);
  assert.equal(await remote.put(2,{...payload,iv:Buffer.alloc(12,4).toString('base64'),cipher:'B'.repeat(24)}),3);
  assert.equal((await remote.get()).version,3);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM snapshots WHERE user_id=?').bind('a').first()).n,2);
  console.log('PASS formal chunk transport: 2.9 MB roundtrip, cross-account denied, interrupted upload safe, immutable chunks, retained prior version, retry and CAS');
 }finally{await worker.dispose()}
});
