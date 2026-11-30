/* Fetch only a user-selected PDF from the explicitly supported source.
 * URLs may contain signed access tokens: never persist, log or forward them. */
(function(root){
 const LIMIT=10*1024*1024;
 function parse(value){
  let url;try{url=new URL(value.trim())}catch{throw Error('请输入完整的 HTTPS 合同文件网址。')}
  if(url.protocol!=='https:'||url.hostname!=='fs.hzins.com'||url.port||url.username||url.password)throw Error('目前仅支持 https://fs.hzins.com 下的合同文件网址。');
  if(url.pathname==='/')throw Error('这只是网站域名。请复制正在查看的合同的完整网址，包含后面的文件路径。');
  if(url.href.length>8192)throw Error('网址过长，请改为导入 PDF 文件。');
  url.hash='';return url.href;
 }
 async function download(value,{signal,progress=()=>{},fetcher=root.fetch.bind(root)}={}){
  const url=parse(value),controller=new AbortController();let timeout=false;
  const cancel=()=>controller.abort();if(signal?.aborted)throw Error('已取消网址导入');
  signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(()=>{timeout=true;controller.abort()},45000);
  try{
   progress('正在从合同网站读取 PDF，网址不会保存或同步…');
   const response=await fetcher(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:controller.signal});
   if(!response.ok)throw Error('access');
   if(/text\/html|application\/json/i.test(response.headers.get('content-type')||''))throw Error('page');
   if(Number(response.headers.get('content-length'))>LIMIT)throw Error('size');
   const reader=response.body?.getReader();if(!reader)throw Error('access');
   const chunks=[];let size=0;
   while(true){const {done,value:chunk}=await reader.read();if(done)break;size+=chunk.byteLength;if(size>LIMIT){await reader.cancel();throw Error('size')}chunks.push(chunk);progress('正在读取 PDF · '+(size/1024/1024).toFixed(1)+' MB')}
   if(controller.signal.aborted)throw Error('cancel');
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
   if(!new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-'))throw Error('page');
   // A neutral filename avoids embedding a policy ID or access token in metadata.
   return new File([bytes],'网址导入合同.pdf',{type:'application/pdf'});
  }catch(e){
   if(signal?.aborted)throw Error('已取消网址导入');
   if(timeout)throw Error('读取超时。请在 Safari 原页面将 PDF 保存到“文件”，再导入。');
   if(e.message==='size')throw Error('合同超过 10 MB，请保存文件并在本机拆分后导入。');
   if(e.message==='page')throw Error('这个网址返回的是网页或登录页面，不是 PDF 文件。请在原页面打开合同 PDF，再复制网址，或保存到“文件”后导入。');
   throw Error('未能读取合同：可能是链接过期、需要登录、发生跳转，或网站不允许跨网站读取。请在 Safari 原页面选择“分享 → 保存到文件”，然后导入 PDF。');
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
 }
 root.ContractURL={parse,download};
})(globalThis);
