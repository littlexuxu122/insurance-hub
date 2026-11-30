(function(root){
 const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
 class AccountAuth{
  constructor(base){this.base=base;this.key='insurance-account:'+base;this.session=null}
  client(){return new CloudflareRemote({base:this.base,token:this.session?.token})}
  async restore(){
   let saved;try{saved=JSON.parse(localStorage.getItem(this.key)||'null')}catch{}
   if(!saved?.token||saved.expiresAt<=Date.now()){localStorage.removeItem(this.key);return null}
   this.session=saved;
   try{const result=await this.client().request('/api/auth/me');if(this.session!==saved)return this.session;saved.user=result.user;return saved}catch(e){if(this.session!==saved)return this.session;if(e.status===401){this.session=null;localStorage.removeItem(this.key);return null}this.session=null;throw e}
  }
  async login(username,password,register=false,invite=''){
   username=username.trim().toLowerCase();if(!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username))throw Error('用户名需为 3–32 位小写字母、数字、下划线或短横线。');
   if(password.length<12||password.length>256)throw Error('登录密码需要 12–256 个字符，请与资料库解密密码区分。');
   const client=new CloudflareRemote({base:this.base});
   const salt=register?hex(crypto.getRandomValues(new Uint8Array(16))):(await client.request('/api/auth/salt','POST',{username})).salt;
   if(!/^[a-f0-9]{32}$/.test(salt))throw Error('登录服务响应异常');
   const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
   const credential=hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt:Uint8Array.from(salt.match(/../g),h=>parseInt(h,16))},key,256));
   const session=await client.request('/api/auth/'+(register?'register':'login'),'POST',{username,credential,...(register?{salt,invite}: {})});
   localStorage.setItem(this.key,JSON.stringify(session));this.session=session;return session;
  }
  expire(){this.session=null;localStorage.removeItem(this.key)}
  async logout(){try{if(this.session)await this.client().request('/api/auth/logout','POST',{})}finally{this.session=null;localStorage.removeItem(this.key)}}
 }
 root.AccountAuth=AccountAuth;
})(globalThis);
