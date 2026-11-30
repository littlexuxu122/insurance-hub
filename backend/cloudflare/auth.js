// Login KDF runs in the browser (PBKDF2/SHA-256/600000, per-account random
// salt). Its 256-bit result is a password-equivalent, sent only over HTTPS.
// Store only a keyed HMAC verifier. AUTH_PEPPER lives in Worker secrets, never D1.
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
const fail=(message,status)=>Object.assign(Error(message),{status});
export const digest=async v=>hex(await crypto.subtle.digest('SHA-256',enc.encode(v)));
async function hmac(secret,value){const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,enc.encode(value)))}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0}
const username=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{2,31}$/.test(v);
const saltOK=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
export async function limit(env,key,max,windowMs){
 const now=Date.now();const r=await env.DB.prepare('INSERT INTO auth_limits(key,attempts,reset_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN reset_at<=? THEN 1 ELSE attempts+1 END,reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END RETURNING attempts').bind(key,now+windowMs,now,now).first();
 if(r.attempts>max)throw fail('尝试过于频繁，请稍后再试。',429);
}
export async function authenticate(request,env){
 const token=request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(!token)throw fail('请先登录独立账号',401);
 const hashed=await digest(token);const user=await env.DB.prepare('SELECT a.id,a.username FROM sessions s JOIN accounts a ON a.id=s.user_id WHERE s.digest=? AND s.expires_at>?').bind(hashed,Date.now()).first();
 if(!user)throw fail('登录已过期，请重新登录；本机资料仍保留。',401);return {...user,sessionDigest:hashed};
}
export async function auth(request,env,body,reply){
 if(!env.AUTH_PEPPER||env.AUTH_PEPPER.length<32)throw fail('账号服务尚未配置',503);
 const path=new URL(request.url).pathname;
 if(path==='/api/auth/me'&&request.method==='GET'){const u=await authenticate(request,env);return reply({user:{id:u.id,username:u.username}})}
 if(path==='/api/auth/logout'&&request.method==='POST'){const u=await authenticate(request,env);await env.DB.prepare('DELETE FROM sessions WHERE digest=?').bind(u.sessionDigest).run();return reply({ok:true})}
 if(!['/api/auth/salt','/api/auth/register','/api/auth/login'].includes(path)||request.method!=='POST')throw fail('接口不存在',404);
 const ip=request.headers.get('CF-Connecting-IP')||'local';const ipKey=await hmac(env.AUTH_PEPPER,'ip:'+ip);
 await limit(env,'ip:'+ipKey,60,15*60000);
 const b=await body(request,2048);if(!username(b.username))throw fail('用户名需为 3–32 位小写字母、数字、下划线或短横线。',400);
 if(path==='/api/auth/salt'){
  if(Object.keys(b).join(',')!=='username')throw fail('格式不正确',400);
  const account=await env.DB.prepare('SELECT salt FROM accounts WHERE username=?').bind(b.username).first();
  // Unknown names get a stable indistinguishable salt. Do not reveal membership.
  return reply({salt:account?.salt||(await hmac(env.AUTH_PEPPER,'missing:'+b.username)).slice(0,32),iterations:600000});
 }
 if(typeof b.credential!=='string'||!(/^[a-f0-9]{64}$/.test(b.credential)))throw fail('登录凭据格式不正确',400);
 const nameKey=await hmac(env.AUTH_PEPPER,'username:'+b.username);await limit(env,'name:'+nameKey,12,15*60000);
 const verifier=await hmac(env.AUTH_PEPPER,'credential:'+b.username+':'+b.credential);
 let user;
 if(path==='/api/auth/register'){
  if(Object.keys(b).sort().join(',')!=='credential,invite,salt,username'||!saltOK(b.salt))throw fail('注册格式不正确',400);
  if(!env.REGISTRATION_CODE||!equal(b.invite,env.REGISTRATION_CODE))throw fail('注册邀请码不正确。请使用此私人服务所有者提供的邀请码。',403);
  // Personal deployment: bounded signup prevents public database exhaustion.
  await limit(env,'registration',20,86400000);
  const id=crypto.randomUUID();const inserted=await env.DB.prepare('INSERT INTO accounts(id,username,credential,salt,created_at) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM accounts)<10 ON CONFLICT(username) DO NOTHING RETURNING id,username').bind(id,b.username,verifier,b.salt,Date.now()).first();
  if(!inserted)throw fail('此用户名不可用，或个人服务的账号名额已满。',409);user=inserted;
  await env.DB.prepare('INSERT INTO vaults(user_id) VALUES(?) ON CONFLICT DO NOTHING').bind(user.id).run();
 }else{
  if(Object.keys(b).sort().join(',')!=='credential,username')throw fail('登录格式不正确',400);
  const account=await env.DB.prepare('SELECT id,username,credential FROM accounts WHERE username=?').bind(b.username).first();
  if(!equal(account?.credential||'0'.repeat(64),verifier)||!account)throw fail('用户名或登录密码不正确',401);user={id:account.id,username:account.username};
  // Repairs an interrupted signup before the first session is issued.
  await env.DB.prepare('INSERT INTO vaults(user_id) VALUES(?) ON CONFLICT DO NOTHING').bind(user.id).run();
 }
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),expiresAt=Date.now()+30*86400000;
 await env.DB.batch([
  env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND expires_at<?').bind(user.id,Date.now()),
  env.DB.prepare('INSERT INTO sessions(digest,user_id,expires_at) VALUES(?,?,?)').bind(await digest(token),user.id,expiresAt)
 ]);
 return reply({user,token,expiresAt},path.endsWith('register')?201:200);
}
