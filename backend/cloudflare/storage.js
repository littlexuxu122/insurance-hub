// Encrypted immutable chunks + an atomic manifest pointer. An interrupted upload
// never replaces a readable snapshot. Retain one previous committed snapshot.
export const CHUNK_SIZE=131072, MAX_SIZE=91000000;
const error=(message,status=400)=>Object.assign(Error(message),{status});
export async function storage(request,env,user,body,reply){
 const path=new URL(request.url).pathname, db=env.DB;
 const head=()=>db.prepare('SELECT version,current_id,previous_id FROM vaults WHERE user_id=?').bind(user.id).first();
 if(path==='/api/vault' && request.method==='GET'){
  const h=await head();return reply(h?.current_id?{version:h.version,id:h.current_id}:null);
 }
 if(path==='/api/uploads' && request.method==='POST'){
  const b=await body(request,2048);
  if(Object.keys(b).sort().join(',')!=='format,iv,salt,size'||b.format!==1||!(/^[A-Za-z0-9+/]{22}==$/.test(b.salt))||!(/^[A-Za-z0-9+/]{16}$/.test(b.iv))||!Number.isSafeInteger(b.size)||b.size<24||b.size>MAX_SIZE||b.size%4)throw error('加密资料格式或大小不支持');
  // Remove abandoned uploads only after a day. Committed current/previous are
  // protected even if old. Foreign keys cascade only their encrypted chunks.
  await db.prepare('DELETE FROM snapshots WHERE user_id=? AND created_at<? AND id NOT IN (SELECT current_id FROM vaults WHERE current_id IS NOT NULL UNION SELECT previous_id FROM vaults WHERE previous_id IS NOT NULL)').bind(user.id,Date.now()-86400000).run();
  const existing=await db.prepare('SELECT id,parts FROM snapshots WHERE user_id=? AND salt=? AND iv=? AND size=?').bind(user.id,b.salt,b.iv,b.size).first();
  if(existing)return reply({...existing,chunkSize:CHUNK_SIZE});
  const id=crypto.randomUUID().replaceAll('-',''),parts=Math.ceil(b.size/CHUNK_SIZE);
  const r=await db.prepare('INSERT INTO snapshots(id,user_id,salt,iv,size,parts,created_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COALESCE(SUM(size),0) FROM snapshots)+?<=350000000 AND (SELECT COUNT(*) FROM snapshots WHERE user_id=?)<4').bind(id,user.id,b.salt,b.iv,b.size,parts,Date.now(),b.size,user.id).run();
  if(!r.meta.changes)throw error('同步空间或未完成上传达到上限，请稍后重试；本机资料仍保留。',413);
  return reply({id,parts,chunkSize:CHUNK_SIZE},201);
 }
 const m=path.match(/^\/api\/uploads\/([a-f0-9]{32})(?:\/(\d+|commit))?$/);
 if(!m)throw error('接口不存在',404);
 const snapshot=await db.prepare('SELECT * FROM snapshots WHERE id=? AND user_id=?').bind(m[1],user.id).first();
 if(!snapshot)throw error('资料不存在或无权访问',404);
 if(!m[2]&&request.method==='GET')return reply({id:snapshot.id,salt:snapshot.salt,iv:snapshot.iv,format:1,size:snapshot.size,parts:snapshot.parts,chunkSize:CHUNK_SIZE});
 if(m[2]==='commit'&&request.method==='POST'){
  const b=await body(request,1024);if(Object.keys(b).join(',')!=='expectedVersion'||!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion<0)throw error('版本格式不正确');
  const h=await head();if(h?.current_id===snapshot.id)return reply({version:h.version});
  const count=await db.prepare('SELECT COUNT(*) AS n,COALESCE(SUM(LENGTH(cipher)),0) AS size FROM chunks WHERE snapshot_id=?').bind(snapshot.id).first();
  if(count.n!==snapshot.parts||count.size!==snapshot.size)throw error('资料尚未上传完整',409);
  const r=await db.prepare('UPDATE vaults SET previous_id=current_id,current_id=?,version=version+1 WHERE user_id=? AND version=? AND current_id IS NOT ? AND previous_id IS NOT ?').bind(snapshot.id,user.id,b.expectedVersion,snapshot.id,snapshot.id).run();
  if(!r.meta.changes)throw error('另一台设备已更新，请同步后合并；本机修改已保留。',409);
  // Only superseded committed snapshots older than the retained previous are
  // eligible here; an in-flight upload is not removed by another device.
  if(h?.previous_id)await db.prepare('DELETE FROM snapshots WHERE id=? AND user_id=? AND id NOT IN (SELECT current_id FROM vaults WHERE current_id IS NOT NULL UNION SELECT previous_id FROM vaults WHERE previous_id IS NOT NULL)').bind(h.previous_id,user.id).run();
  return reply({version:b.expectedVersion+1});
 }
 const n=Number(m[2]);if(!/^\d+$/.test(m[2]||'')||!Number.isSafeInteger(n)||n>=snapshot.parts)throw error('分片不存在',404);
 if(request.method==='GET'){
  const c=await db.prepare('SELECT cipher FROM chunks WHERE snapshot_id=? AND part=?').bind(snapshot.id,n).first();if(!c)throw error('分片不存在',404);return reply(c);
 }
 if(request.method==='PUT'){
  const b=await body(request,CHUNK_SIZE+1024),expected=n===snapshot.parts-1?snapshot.size-n*CHUNK_SIZE:CHUNK_SIZE;
  if(Object.keys(b).join(',')!=='cipher'||typeof b.cipher!=='string'||b.cipher.length!==expected||!(/^[A-Za-z0-9+/]+={0,2}$/.test(b.cipher))||(n<snapshot.parts-1&&b.cipher.includes('=')))throw error('加密分片格式不正确');
  // Immutable even after commit, including retries from an old device.
  await db.prepare('INSERT INTO chunks(snapshot_id,part,cipher) VALUES(?,?,?) ON CONFLICT(snapshot_id,part) DO NOTHING').bind(snapshot.id,n,b.cipher).run();
  const saved=await db.prepare('SELECT cipher FROM chunks WHERE snapshot_id=? AND part=?').bind(snapshot.id,n).first();if(saved?.cipher!==b.cipher)throw error('分片已存在且内容不同',409);
  return reply({ok:true});
 }
 throw error('请求方式不支持',405);
}
