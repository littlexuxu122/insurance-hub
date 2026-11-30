/* Only ciphertext and sync version metadata are persisted. Keys stay in memory. */
(function(root){
 const enc=new TextEncoder(),dec=new TextDecoder(),aad=enc.encode('insurance-vault-v1');
 let db,key=null,revision=0,salt=null,epoch=0;
 const b64=buf=>{let s='';for(const byte of new Uint8Array(buf))s+=String.fromCharCode(byte);return btoa(s)};
 const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 function database(){return new Promise((resolve,reject)=>{if(db)return resolve(db);const req=indexedDB.open('insurance-private-vault',1);req.onupgradeneeded=()=>req.result.createObjectStore('vault');req.onsuccess=()=>{db=req.result;resolve(db)};req.onerror=()=>reject(Error('无法打开本地资料库，请检查浏览器存储权限。'))})}
 async function read(){const d=await database();return new Promise((resolve,reject)=>{const req=d.transaction('vault').objectStore('vault').get('state');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error('资料库读取失败'))})}
 async function derive(password,s){const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt:s,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
 async function seal(state,k){const iv=crypto.getRandomValues(new Uint8Array(12)),data=enc.encode(JSON.stringify(state));if(data.byteLength>65*1024*1024)throw Error('资料库超过容量上限，请先备份并分开管理。');return {iv,cipher:await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},k,data)}}
 async function decrypt(saved,k){try{return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv,additionalData:aad},k,saved.cipher)))}catch{throw Error('解锁密码不正确或资料库已损坏；原记录未改变。')}}
 // Compare-and-swap and account binding checks happen inside the same transaction.
 async function change(expected,start,make){const d=await database();return new Promise((resolve,reject)=>{const tx=d.transaction('vault','readwrite'),store=tx.objectStore('vault');let failure,result;const r=store.get('state');r.onsuccess=()=>{try{if(epoch!==start)throw Error('操作已取消：资料库已锁定');if(expected!=null&&(r.result?.revision||0)!==expected)throw Error('另一页面已更新资料库，请刷新并解锁后重试，未覆盖原数据。');result=make(r.result);store.put(result,'state')}catch(e){failure=e;tx.abort()}};tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure||Error('资料库保存失败，原资料未覆盖。'));tx.onerror=()=>reject(Error('资料库保存失败，可能空间不足。'))})}
 async function persist(state){if(!key)throw Error('资料库已锁定，请重新解锁');const start=epoch,expected=revision,sealed=await seal(state,key),s=salt;await change(expected,start,old=>({format:1,salt:s,revision:expected+1,...sealed,...(old?.sync?{sync:old.sync}:{})}));revision=expected+1}
 async function unlock(password,initial){const saved=await read(),s=saved?saved.salt:crypto.getRandomValues(new Uint8Array(16)),candidate=await derive(password,s);let state;if(saved)state=await decrypt(saved,candidate);else{if(password.length<12)throw Error('请设置至少 12 个字符的解锁密码');state=initial||{records:[],contracts:[]}}key=candidate;salt=s;revision=saved?.revision||0;epoch++;if(!saved)await persist(state);return state}
 function envelope(saved){if(!saved)throw Error('本机资料库不存在');return {format:1,salt:b64(saved.salt),iv:b64(saved.iv),cipher:b64(saved.cipher)}}
 function parseEnvelope(value){if(!value||value.format!==1||Object.keys(value).sort().join(',')!=='cipher,format,iv,salt')throw Error('云端密文格式不正确');for(const [field,min,max] of [['salt',24,24],['iv',16,16],['cipher',24,91000000]]){const v=value[field];if(typeof v!=='string'||v.length<min||v.length>max||v.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(v))throw Error('云端密文格式不正确')}const parsed={format:1,salt:from64(value.salt),iv:from64(value.iv),cipher:from64(value.cipher).buffer};if(parsed.salt.length!==16||parsed.iv.length!==12||parsed.cipher.byteLength<16)throw Error('云端密文格式不正确');return parsed}
 function checkOwner(old,owner){if(!owner||typeof owner!=='string')throw Error('请先登录');if(old?.sync?.owner&&old.sync.owner!==owner)throw Error('本机资料属于另一个账号。请使用原账号，或使用独立浏览器空间。')}
 // Acknowledging an older upload never marks newer local edits as synchronized.
 async function acknowledge(owner,version,uploadedRevision){const start=epoch;if(!key)throw Error('资料库已锁定');if(!Number.isSafeInteger(version)||version<0)throw Error('同步版本不正确');return change(null,start,old=>{checkOwner(old,owner);if(!old)throw Error('资料库不存在');if((old.sync?.version||0)>version)return old;return {...old,sync:{owner,version,cleanRevision:uploadedRevision}}})}
 async function bind(owner){const start=epoch;if(!key)throw Error('资料库已锁定');return change(revision,start,old=>{checkOwner(old,owner);return {...old,sync:old.sync||{owner,version:0,cleanRevision:0}}})}
 // Password is required only for the first download or different key material.
 // transform validates plaintext and may merge local records before re-encryption.
 async function receive(value,{owner,version,password,expectedRevision,transform,dirty=false}){
  const start=epoch,old=await read();checkOwner(old,owner);if(!Number.isSafeInteger(version)||version<1)throw Error('同步版本不正确');if((old?.sync?.version||0)>version)throw Error('云端版本回退，已停止同步');
  const incoming=parseEnvelope(value),candidate=password?await derive(password,incoming.salt):key;
  if(!candidate||(!password&&b64(incoming.salt)!==b64(salt)))throw Error('请用创建云端资料库时的解锁密码连接');
  let state=await decrypt(incoming,candidate);state=transform(state);const sealed=dirty?await seal(state,candidate):incoming;
  const nextRevision=(expectedRevision||0)+1;
  await change(expectedRevision,start,current=>{checkOwner(current,owner);return {format:1,salt:incoming.salt,iv:sealed.iv,cipher:sealed.cipher,revision:nextRevision,sync:{owner,version,cleanRevision:dirty?0:nextRevision}}});
  key=candidate;salt=incoming.salt;revision=nextRevision;return state;
 }
 root.PrivateVault={read,unlock,persist,envelope,parseEnvelope,receive,bind,acknowledge,lock(){key=null;salt=null;epoch++},isUnlocked:()=>!!key,toBase64:b64,fromBase64:from64};if(typeof module!=='undefined')module.exports=root.PrivateVault;
})(globalThis);
