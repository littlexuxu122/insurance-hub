import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const require=createRequire(import.meta.url);
const {JSDOM,VirtualConsole}=require('jsdom');
const {IDBFactory}=require('fake-indexeddb');
const wait=async f=>{for(let n=0;n<400;n++){if(await f())return;await new Promise(r=>setTimeout(r,15))}throw Error('page timeout')};
test('full formal page: local legacy migration, independent account, encrypted contract sync to phone and refresh',async()=>{
 const bundle=await build({entryPoints:['worker.js'],bundle:true,write:false,format:'esm'});
 const worker=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-11-30',d1Databases:{DB:'page-flow'},bindings:{AUTH_PEPPER:'page-test-only-secret-'.repeat(3),REGISTRATION_CODE:'page-invite',ALLOWED_ORIGINS:'https://app.test'}}));
 const windows=[],errors=[],requests=[];let offline=false,holdAuth=false,releaseAuth;
 const fixture=JSON.parse(await fs.readFile('tests/fixture.json','utf8')).text;
 const html=await fs.readFile('../../index.html','utf8');
 const scripts=await Promise.all(['sync-config','sync-remote','sync-auth','sync-core','sync','backup-crypto','vault','contract-core','contract-reader','contract-url','cloud-client','contracts','app'].map(async name=>({name,code:await fs.readFile('../../'+name+'.js','utf8')})));
 function page({db=new IDBFactory(),saved={},legacy=false}={}){
  const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(html,{url:'https://app.test/insurance/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});windows.push(dom.window);const w=dom.window;
  Object.defineProperty(w,'crypto',{value:webcrypto});w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.indexedDB=db;w.File=File;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
  w.fetch=async(url,opts)=>{if(holdAuth&&url.endsWith('/api/auth/me'))await new Promise(r=>releaseAuth=r);if(offline)throw Error('模拟断网');requests.push(opts?.body||'');return worker.dispatchFetch(url,{...opts,headers:{...opts?.headers,Origin:'https://app.test'}})};
  for(const [k,v] of Object.entries(saved))w.localStorage.setItem(k,v);
  if(legacy)w.localStorage.setItem('insurance-hub-v1',JSON.stringify([{member:'虚构家人',name:'旧本机记录',type:'医疗险'}]));
  for(const {name,code} of scripts){vm.runInContext(code,dom.getInternalVMContext());if(name==='sync-config')w.INSURANCE_SYNC_CONFIG={url:'https://formal-test.workers.dev'}}
  return {w,db,$:s=>w.document.querySelector(s)};
 }
 async function login(p,signup){p.$('#syncUsername').value='pageowner';p.$('#syncLoginPassword').value='Different-Login-Password-123';p.$('#syncRegister').checked=signup;p.$('#syncInvite').value='page-invite';await p.$('#syncLogin').onsubmit({preventDefault(){}});assert(p.$('#syncIdentity').textContent.includes('pageowner'),p.$('#syncMessage').textContent)}
 try{
  const db=await worker.getD1Database('DB');await db.exec((await fs.readFile('migrations/0001_sync.sql','utf8')).replaceAll('\n',' ').replace(/--[^]*?PRAGMA/,'PRAGMA'));
  const a=page({legacy:true});await wait(()=>a.$('#syncDialog').open);assert(!a.$('#vaultGate').open);assert(a.$('#syncStep').textContent.includes('第 1 步'));await login(a,true);assert(a.$('#vaultGate').open);assert(a.$('#vaultAccount').textContent.includes('pageowner'));assert(a.$('#vaultAccount').textContent.includes('第 2 步'));
  a.$('#vaultPassword').value='Vault-Secret-Only-Device-123';a.$('#vaultRepeat').value='Vault-Secret-Only-Device-123';a.$('#legacyConsent').checked=true;await a.$('#vaultForm').onsubmit({preventDefault(){}});assert(!a.$('#vaultGate').open,a.$('#vaultError').textContent);
  a.$('#importContractUrl').click();a.$('#contractUrl').value='https://fs.hzins.com';await a.$('#contractUrlForm').onsubmit({preventDefault(){}});assert(a.$('#contractUrlError').textContent.includes('域名'));assert.equal(a.$('#contractUrl').value,'');a.$('#cancelContractUrl').click();
  const originalFetch=a.w.fetch,originalRead=a.w.ContractReader.read;
  a.w.fetch=async(url,opts)=>{assert.equal(url,'https://fs.hzins.com/sample.pdf?token=private-test-token');assert.equal(opts.credentials,'omit');return new Response('%PDF-1.7\nfixture',{headers:{'content-type':'application/pdf'}})};
  a.w.ContractReader.read=async files=>{assert.equal(files[0].name,'网址导入合同.pdf');return {sources:[{name:files[0].name,type:'application/pdf',data:btoa('%PDF-1.7\nfixture')}],pages:[{page:1,source:0,sourcePage:1,text:fixture,ocr:false}]}};
  a.$('#importContractUrl').click();a.$('#contractUrl').value='https://fs.hzins.com/sample.pdf?token=private-test-token';await a.$('#contractUrlForm').onsubmit({preventDefault(){}});assert(a.$('#contractImport').open);assert.equal(a.$('#contractCount').textContent,'0');assert.equal(a.$('#contractUrl').value,'');assert(!JSON.stringify(a.w.insuranceSyncHooks.current()).includes('private-test-token'));a.$('#cancelContract').click();a.w.fetch=originalFetch;a.w.ContractReader.read=originalRead;
  assert.equal(a.$('#tryContract'),null);assert.equal(a.$('#modeBtn'),null);a.$('#contractFiles').onchange({target:{files:[new a.w.File([fixture.replaceAll('示例守护重大疾病保险','导入验证重疾保险')],'验证.txt',{type:'text/plain'})],value:''}});await wait(()=>!a.$('#contractReview').hidden);a.$('#confirmExtraction').checked=true;await a.$('#saveContract').onclick();assert.equal(a.$('#contractCount').textContent,'1');
  await wait(()=>a.$('#syncMessage').textContent.includes('已同步'));assert(a.$('#syncStatus').textContent.includes('pageowner'));
  assert(!requests.join('').includes('Vault-Secret-Only'));assert(!requests.join('').includes('旧本机记录'));assert(!requests.join('').includes('测试甲'));
  const b=page();await wait(()=>b.$('#syncDialog').open);assert(!b.$('#vaultGate').open);await login(b,false);assert(!b.$('#syncConnect').hidden);assert(b.$('#syncStep').textContent.includes('第 2 步'));
  b.$('#syncPassword').value='wrong';b.$('#syncMergeConsent').checked=true;await b.$('#syncConnect').onsubmit({preventDefault(){}});assert.equal(await b.w.PrivateVault.read(),undefined);
  b.$('#syncPassword').value='Vault-Secret-Only-Device-123';b.$('#syncMergeConsent').checked=true;await b.$('#syncConnect').onsubmit({preventDefault(){}});assert(!b.$('#vaultGate').open,b.$('#syncMessage').textContent);assert.equal(b.$('#contractCount').textContent,'1');assert(b.$('#cards').textContent.includes('旧本机记录'));
  // Change the encrypted state offline; the same UI save hook resumes on network.
  const current=a.w.insuranceSyncHooks.current();current.records[0].name='电脑离线改名';offline=true;await a.w.PrivateVault.persist(current);a.w.insuranceSyncHooks.apply(current);await a.$('#syncNow').onclick();assert(a.$('#syncMessage').textContent.includes('断网'));
  offline=false;await a.$('#syncNow').onclick();await b.$('#syncNow').onclick();assert(b.$('#cards').textContent.includes('电脑离线改名'),b.$('#syncMessage').textContent);
  const saved={};for(let n=0;n<b.w.localStorage.length;n++){const k=b.w.localStorage.key(n);saved[k]=b.w.localStorage.getItem(k)}b.w.close();
  const reopened=page({db:b.db,saved});await wait(()=>reopened.$('#vaultGate').open);reopened.$('#vaultPassword').value='Vault-Secret-Only-Device-123';await reopened.$('#vaultForm').onsubmit({preventDefault(){}});assert.equal(reopened.$('#contractCount').textContent,'1');assert(reopened.$('#cards').textContent.includes('电脑离线改名'));assert(reopened.$('#vaultAccount').textContent.includes('已登录：pageowner'));
  reopened.$('[data-contract]').click();reopened.$('#contractQuestion').value='等待期';reopened.$('#searchContract').click();assert(reopened.$('#contractAnswer').textContent.includes('90日'));
  const stored=JSON.stringify((await db.prepare('SELECT * FROM chunks').all()).results);assert(!stored.includes('测试甲'));assert(!stored.includes('电脑离线改名'));assert.deepEqual(errors,[]);
  holdAuth=true;const slowRestore=page({db:b.db,saved});await wait(()=>releaseAuth);slowRestore.$('#syncOffline').click();holdAuth=false;releaseAuth();await new Promise(r=>setTimeout(r,60));assert(slowRestore.$('#vaultAccount').textContent.includes('仅查看本机'));assert(slowRestore.$('#syncStatus').textContent.includes('不同步'));
  reopened.$('#contractDetail').close();reopened.$('#contractFiles').onchange({target:{files:[new reopened.w.File([fixture],'虚构合同.txt',{type:'text/plain'})],value:''}});await wait(()=>!reopened.$('#contractReview').hidden);reopened.$('#confirmExtraction').checked=true;await reopened.$('#saveContract').onclick();assert.equal(reopened.$('#contractCount').textContent,'1');assert(!reopened.$('#cards').textContent.includes('示例守护重大疾病保险'));assert.equal(reopened.w.insuranceSyncHooks.current().contracts.length,2);reopened.$('#showTestData').checked=true;reopened.$('#showTestData').onchange();assert.equal(reopened.$('#contractCount').textContent,'2');assert(reopened.$('#cards').textContent.includes('示例守护重大疾病保险'));reopened.$('#showTestData').checked=false;reopened.$('#showTestData').onchange();assert.equal(reopened.$('#contractCount').textContent,'1');
  const offlinePage=page();await wait(()=>offlinePage.$('#syncDialog').open);offlinePage.$('#syncOffline').click();assert(offlinePage.$('#vaultGate').open);assert(offlinePage.$('#syncStatus').textContent.includes('不同步'));assert(offlinePage.$('#vaultAccount').textContent.includes('仅查看本机'));
  console.log('PASS full formal HTML: existing data retained, account signup/login, contract synced to second browser, wrong vault password rejected, offline resume, reload persisted, contract questions retained');
 }finally{windows.forEach(w=>w.close());await worker.dispose()}
});
