import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
test('independent accounts: real browser KDF, invite, session, rate limits and account isolation',async()=>{
 const bundle=await build({entryPoints:['worker.js'],bundle:true,write:false,format:'esm'});
 const worker=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-11-30',d1Databases:{DB:'formal-auth'},bindings:{AUTH_PEPPER:'test-only-secret-'.repeat(4),REGISTRATION_CODE:'test-invite',ALLOWED_ORIGINS:'https://app.test'}}));
 try{
  const db=await worker.getD1Database('DB');await db.exec((await fs.readFile('migrations/0001_sync.sql','utf8')).replaceAll('\n',' ').replace(/--[^]*?PRAGMA/,'PRAGMA'));
  const requests=[];
  async function browser(){const memory=new Map();const c=vm.createContext({crypto:webcrypto,TextEncoder,Uint8Array,localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},fetch:async(url,opts)=>{requests.push(opts.body||'');return worker.dispatchFetch(url,{...opts,headers:{...opts.headers,Origin:'https://app.test'}})}});for(const p of ['sync-remote','sync-auth'])vm.runInContext(await fs.readFile('../../'+p+'.js','utf8'),c);return new c.AccountAuth('https://api.test')}
  const a=await browser(),b=await browser();
  await assert.rejects(()=>a.login('alice','Login-Password-Test-123',true,'wrong'),/邀请码/);
  const session=await a.login('alice','Login-Password-Test-123',true,'test-invite');assert.equal(session.user.username,'alice');assert.equal(session.token.length,64);
  const account=await db.prepare('SELECT * FROM accounts WHERE username=?').bind('alice').first();assert(!JSON.stringify(account).includes('Login-Password'));assert(!requests.join('').includes('Login-Password'));assert(!JSON.stringify(account).includes(JSON.parse(requests.at(-1)).credential));
  assert.equal((await a.restore()).user.id,session.user.id);
  await assert.rejects(()=>b.login('alice','Incorrect-Password-123'),/不正确/);
  const second=await b.login('alice','Login-Password-Test-123');assert.equal(second.user.id,session.user.id);assert.notEqual(second.token,session.token);
  const remote=a.client(),payload={format:1,salt:Buffer.alloc(16,1).toString('base64'),iv:Buffer.alloc(12,2).toString('base64'),cipher:Buffer.alloc(32,3).toString('base64')};
  assert.equal(await remote.put(0,payload),1);assert.equal((await b.client().get()).payload.cipher,payload.cipher);
  const other=await browser();await other.login('bob','Other-Password-123',true,'test-invite');assert.equal(await other.client().meta(),null);
  const h=await remote.meta();await assert.rejects(()=>other.client().request('/api/uploads/'+h.id),/无权/);
  assert.equal((await worker.dispatchFetch('https://api.test/api/vault')).status,401);
  assert.equal((await worker.dispatchFetch('https://api.test/api/vault',{headers:{Origin:'https://evil.test',Authorization:'Bearer '+session.token}})).status,403);
  let r=await worker.dispatchFetch('https://api.test/api/vault',{method:'OPTIONS',headers:{Origin:'https://app.test'}});assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),'https://app.test');
  await a.logout();await assert.rejects(()=>remote.meta(),/过期/);assert.equal((await b.client().get()).version,1);
  await db.prepare('UPDATE sessions SET expires_at=0 WHERE user_id=?').bind(session.user.id).run();assert.equal(await b.restore(),null);
  for(let i=0;i<13;i++)r=await worker.dispatchFetch('https://api.test/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'unknown',credential:'0'.repeat(64)})});assert.equal(r.status,429);
  assert(!JSON.stringify((await db.prepare('SELECT * FROM sessions').all()).results).includes(second.token));
  console.log('PASS independent account signup/login, wrong password, private invite, KDF, ciphertext-only storage, two-device auth, CORS, logout/expiration, rate limiting');
 }finally{await worker.dispose()}
});
