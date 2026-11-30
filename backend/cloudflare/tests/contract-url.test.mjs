import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs/promises';
const context=vm.createContext({URL,TextDecoder,Uint8Array,File,AbortController,setTimeout,clearTimeout,fetch});
vm.runInContext(await fs.readFile('../../contract-url.js','utf8'),context);
const api=context.ContractURL;
test('URL import: strict host, no credentials/redirect/referrer, no link in file metadata',async()=>{
 for(const bad of ['https://fs.hzins.com','http://fs.hzins.com/x','https://fs.hzins.com.evil.test/x','https://user:pass@fs.hzins.com/x','https://127.0.0.1/x','https://fs.hzins.com:444/x'])assert.throws(()=>api.parse(bad));
 const input='https://fs.hzins.com/private/policy.pdf?token=private-test-token#page=2';let sent;
 const file=await api.download(input,{fetcher:async(url,opts)=>{sent={url,opts};return new Response('%PDF-1.7\nfixture',{headers:{'Content-Type':'application/pdf'}})}});
 assert.equal(sent.opts.credentials,'omit');assert.equal(sent.opts.redirect,'error');assert.equal(sent.opts.cache,'no-store');assert.equal(sent.opts.referrerPolicy,'no-referrer');assert(!sent.url.includes('#'));assert.equal(file.name,'网址导入合同.pdf');assert.equal(file.type,'application/pdf');assert(!(await file.text()).includes('private-test-token'));
});
test('URL import: reject login HTML, non-PDF, HTTP failure, oversized headers/streams and cancellation',async()=>{
 const url='https://fs.hzins.com/file.pdf?secret=never-echo';
 for(const make of [()=>new Response('<html>login</html>',{headers:{'content-type':'text/html'}}),()=>new Response('not PDF'),()=>new Response('',{status:403}),()=>new Response('PDF',{headers:{'content-length':String(11*1024*1024)}}),()=>new Response(new Uint8Array(10*1024*1024+1))]){
  await assert.rejects(()=>api.download(url,{fetcher:async()=>make()}),e=>!e.message.includes('never-echo'));
 }
 await assert.rejects(()=>api.download(url,{fetcher:async()=>{throw Error(url)}}),e=>e.message.includes('跨网站')&&!e.message.includes('secret'));
 const controller=new AbortController();controller.abort();let fetched=false;
 await assert.rejects(()=>api.download(url,{signal:controller.signal,fetcher:async()=>{fetched=true}}),/取消/);assert.equal(fetched,false);
});
