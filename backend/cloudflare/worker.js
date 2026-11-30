import {storage} from './storage.js';
import {auth,authenticate,limit} from './auth.js';
export async function boundedJSON(request,max=2048){
 if(!request.headers.get('content-type')?.startsWith('application/json'))throw Object.assign(Error('仅接受 JSON 请求'),{status:400});
 if(Number(request.headers.get('content-length'))>max)throw Object.assign(Error('请求过大'),{status:413});
 const reader=request.body?.getReader();if(!reader)throw Object.assign(Error('请求内容为空'),{status:400});
 let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Object.assign(Error('请求过大'),{status:413})}chunks.push(value)}
 const bytes=new Uint8Array(size);let n=0;for(const c of chunks){bytes.set(c,n);n+=c.length}let result;try{result=JSON.parse(new TextDecoder().decode(bytes))}catch{throw Object.assign(Error('JSON 格式不正确'),{status:400})}
 if(!result||typeof result!=='object'||Array.isArray(result))throw Object.assign(Error('格式不正确'),{status:400});return result;
}
export default {async fetch(request,env){
 const url=new URL(request.url),origin=request.headers.get('Origin');
 const allowed=(env.ALLOWED_ORIGINS||'').split(',').filter(Boolean);
 const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin'};
 if(origin&&allowed.includes(origin)){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Methods']='GET,POST,PUT,OPTIONS';headers['Access-Control-Allow-Headers']='Authorization,Content-Type';headers['Access-Control-Max-Age']='600'}
 const reply=(v,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(origin&&!allowed.includes(origin))return reply({error:'不接受此网页来源'},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 try{
  if(url.pathname==='/api/health'&&request.method==='GET'){await env.DB.prepare('SELECT 1').first();return reply({ok:true,build:'insurance-sync-1'})}
  if(url.pathname.startsWith('/api/auth/'))return await auth(request,env,boundedJSON,reply);
  const user=await authenticate(request,env);
  // Shared per-account budget covers both devices. Enough for a 65 MiB upload
  // and download while limiting an abused bearer token.
  await limit(env,'sync:'+user.id,1800,15*60000);
  return await storage(request,env,user,boundedJSON,reply);
 }catch(e){return reply({error:e.status?e.message:'同步服务暂时不可用，本机资料已保留。'},e.status||503)}
}};
