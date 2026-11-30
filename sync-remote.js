/* Transport only. Passwords for the local vault never enter this module. */
(function(root){
 class CloudflareRemote{
  constructor({base,token,fetcher=root.fetch.bind(root)}){this.base=base.replace(/\/$/,'');this.token=token;this.fetcher=fetcher;this.upload=null}
  async request(path,method='GET',body){
   const response=await this.fetcher(this.base+path,{method,headers:{...(this.token?{Authorization:'Bearer '+this.token}:{}),...(body?{'Content-Type':'application/json'}:{})},cache:'no-store',credentials:'omit',...(body?{body:JSON.stringify(body)}:{})});
   let value;try{value=await response.json()}catch{throw Error('同步服务没有正确响应，本机资料已保留。')}
   if(!response.ok){const error=Error(value.error||'同步服务暂不可用');error.status=response.status;throw error}return value;
  }
  async meta(){return this.request('/api/vault')}
  async get(){
   const head=await this.meta();if(!head)return null;
   const manifest=await this.request('/api/uploads/'+head.id);
   if(manifest.format!==1||manifest.chunkSize!==131072||!Number.isSafeInteger(manifest.size)||manifest.size<24||manifest.size>91000000||manifest.parts!==Math.ceil(manifest.size/131072))throw Error('云端资料清单异常，未修改本机资料。');
   const chunks=[];for(let n=0;n<manifest.parts;n++){const c=await this.request('/api/uploads/'+head.id+'/'+n);if(typeof c.cipher!=='string'||c.cipher.length!==(n===manifest.parts-1?manifest.size-n*131072:131072))throw Error('云端分片不完整，请重新同步。');chunks.push(c.cipher);this.onProgress?.('正在读取加密资料 · '+Math.round((n+1)/manifest.parts*100)+'%')}
   return {version:head.version,payload:{format:1,salt:manifest.salt,iv:manifest.iv,cipher:chunks.join('')}};
  }
  async put(expectedVersion,payload){
   // Reuse immutable upload after a lost response rather than reserve another
   // entire snapshot. A changed local snapshot is uploaded separately.
   if(!this.upload||this.upload.payload.cipher!==payload.cipher){
    const m=await this.request('/api/uploads','POST',{format:1,salt:payload.salt,iv:payload.iv,size:payload.cipher.length});this.upload={...m,payload,next:0};
   }
   const u=this.upload;
   for(;u.next<u.parts;u.next++){await this.request('/api/uploads/'+u.id+'/'+u.next,'PUT',{cipher:payload.cipher.slice(u.next*u.chunkSize,(u.next+1)*u.chunkSize)});this.onProgress?.('正在上传加密资料 · '+Math.round((u.next+1)/u.parts*100)+'%')}
   const result=await this.request('/api/uploads/'+u.id+'/commit','POST',{expectedVersion});this.upload=null;return result.version;
  }
 }
 root.CloudflareRemote=CloudflareRemote;
})(globalThis);
