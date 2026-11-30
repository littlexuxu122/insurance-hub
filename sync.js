/* Account first, then local decryption. Never imply that local saves are synced. */
(function(root){
 let client,engine,user,enabled=false,timer,auth,localOnly=false,navigation=0;
 const $=s=>document.querySelector(s),config=root.INSURANCE_SYNC_CONFIG||{};
 const configured=()=>/^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(config.url||'');
 function status(text){const prefix=user?'账号 '+user.username+' · ':'';$('#syncStatus').textContent=prefix+text;$('#syncMessage').textContent=text}
 function enabledKey(){return 'insurance-sync-enabled:'+config.url+':'+user.id}
 function show(){const d=$('#syncDialog');$('#syncClose').hidden=!PrivateVault.isUnlocked();if(!d.open)d.showModal()}
 function step(title,text){$('#syncStep').textContent=title;$('#syncHelp').textContent=text}
 function createEngine(){
  engine?.stop();client=auth.client();const active=client;
  client.onProgress=text=>{if(client===active&&enabled)status(text+' · 尚未完成同步')};
  engine=new SyncEngine({vault:PrivateVault,owner:config.url+'#'+user.id,hooks:root.insuranceSyncHooks,remote:client});
 }
 function onSession(session){
  engine?.stop();engine=null;user=session?.user||null;enabled=false;localOnly=false;
  $('#syncIdentity').textContent=user?'已登录：'+user.username:'尚未登录账号';
  $('#syncAuth').hidden=!!user;$('#syncAccount').hidden=!user;$('#syncConnect').hidden=true;
  step(user?'第 2 步 · 解锁保险资料':'第 1 步 · 登录账号',user?'账号登录成功。资料仍然加密，接下来使用资料库解密密码。':'先用用户名和登录密码登录，才能找到电脑与手机共用的资料。登录密码不是资料库解密密码。');
  status(user?'已登录 · 资料尚未解锁，尚未确认同步':'未登录 · 仅本机保存，未同步');
 }
 function localGate(){
  $('#syncDialog').close();$('#vaultAccount').textContent=localOnly?'仅查看本机资料 · 不同步':'已登录：'+user.username+' · 第 2 步：解锁资料';
  $('#vaultDescription').textContent=localOnly?'本次只读取这台设备保存的资料。修改不会同步到其他设备。':'输入资料库解密密码后连接此账号同步。已有本机记录会保留；如云端也有资料，将提示合并。此密码不会上传。';
  $('#vaultSubmit').textContent=localOnly?'进入本机资料（不同步）':($('#vaultRepeatLabel').hidden?'解锁并连接同步':'创建资料库并连接同步');
  $('#vaultSync').textContent=localOnly?'返回账号登录':'返回账号与同步';
  if(!$('#vaultGate').open)$('#vaultGate').showModal();
 }
 async function route(){
  if(!user)return show();
  localOnly=false;enabled=true;localStorage.setItem(enabledKey(),'true');createEngine();
  status('正在检查此账号的云端资料 · 尚未确认同步');
  try{
   const active=engine,saved=await PrivateVault.read();if(active!==engine||!enabled)return;
   if(saved?.sync?.owner&&saved.sync.owner!==config.url+'#'+user.id)throw Error('这台设备的资料属于另一个账号，请退出后登录原账号。');
   if((saved||localStorage.getItem('insurance-hub-v1'))&&!PrivateVault.isUnlocked()){localGate();return}
   await tick(true);
  }catch(e){status('未同步 · '+e.message);show()}
 }
 async function tick(routing=false){
  if(!enabled||!engine||document.hidden)return;
  const current=engine;
  try{
   const result=await current.tick();if(current!==engine||!result)return;
   const local=await PrivateVault.read();if(current!==engine)return;
   if(result.status==='synced'&&local?.revision!==local?.sync?.cleanRevision)result.status='waiting';
   const pending=['connect','conflict'].includes(result.status);$('#syncConnect').hidden=!pending;
   const messages={waiting:'本机有新的修改 · 等待同步',synced:'已同步 · 本机与云端版本一致',connect:'云端已有资料 · 输入电脑上的资料库解密密码后读取',conflict:'尚未同步 · 两端都有修改，请合并，保留两端不同内容',locked:'资料已锁定 · 解锁后检查同步',create:'此账号还没有云端资料 · 请创建资料库',editing:'等待同步 · 关闭编辑窗口后读取云端更新'};
   status(messages[result.status]||'正在同步');
   if(result.status==='waiting')setTimeout(()=>tick(),0);
   if(pending){step(result.status==='conflict'?'合并两端资料':'第 2 步 · 解锁云端资料','使用电脑上的资料库解密密码，不是账号登录密码。解密仅在这台设备完成。');if(routing||!PrivateVault.isUnlocked())show()}
   else if(routing&&['create','locked'].includes(result.status))localGate();
   else if(result.status==='synced'){step('资料已解锁','本机与云端版本一致。之后修改会自动同步；断网时会明确提示等待同步。');$('#syncClose').hidden=false;}
  }catch(e){if(current===engine){if(e.status===401){auth.expire();onSession(null);show()}status('未同步 · '+e.message)}}
 }
 async function boot(){
  $('#openSync').onclick=show;
  $('#vaultSync').onclick=()=>{$('#vaultGate').close();show()};
  $('#syncNow').onclick=()=>tick(true);$('#enableSync').onclick=route;
  $('#syncOffline').onclick=()=>{navigation++;localOnly=true;enabled=false;engine?.stop();engine=null;status('仅本机保存 · 本次不连接云端，不同步');localGate()};
  $('#syncDialog').addEventListener('cancel',e=>{if(!PrivateVault.isUnlocked())e.preventDefault()});
  $('#syncRegister').onchange=()=>{$('#syncInviteLabel').hidden=!$('#syncRegister').checked;$('#syncLoginPassword').autocomplete=$('#syncRegister').checked?'new-password':'current-password';$('#sendSyncCode').textContent=$('#syncRegister').checked?'创建账号，下一步':'登录，下一步'};
  $('#syncLogin').onsubmit=async e=>{
   e.preventDefault();const attempt=++navigation,b=$('#sendSyncCode');b.disabled=true;
   try{const session=await auth.login($('#syncUsername').value,$('#syncLoginPassword').value,$('#syncRegister').checked,$('#syncInvite').value.trim());if(attempt!==navigation)return;$('#syncLoginPassword').value='';$('#syncInvite').value='';onSession(session);await route()}catch(e){status('未登录 · '+e.message)}finally{b.disabled=false}
  };
  $('#syncConnect').onsubmit=async e=>{
   e.preventDefault();const b=$('#connectSync');b.disabled=true;const password=$('#syncPassword').value;$('#syncPassword').value='';
   try{if(!$('#syncMergeConsent').checked)throw Error('请确认保留并合并不同版本');const current=engine;await current.connect(password);if(current!==engine)return;$('#syncConnect').hidden=true;$('#syncMergeConsent').checked=false;await tick();$('#syncDialog').close()}catch(e){status('未同步 · '+e.message)}finally{b.disabled=false}
  };
  $('#syncSignOut').onclick=async()=>{navigation++;if(user)localStorage.removeItem(enabledKey());enabled=false;engine?.stop();PrivateVault.lock();try{await auth.logout()}finally{ContractUI.lock()}};
  $('#syncDialog').addEventListener('close',()=>{$('#syncPassword').value='';$('#syncLoginPassword').value='';$('#syncInvite').value='';$('#syncMergeConsent').checked=false});
  if(!configured()){localOnly=true;status('仅本机保存 · 同步服务未接入');return}
  auth=new AccountAuth(config.url);step('正在检查登录状态','确认账号后再解锁资料。');show();
  const attempt=navigation;
  try{const session=await auth.restore();if(attempt===navigation){onSession(session);if(user)await route()}}catch(e){if(attempt===navigation){onSession(null);status('无法连接账号服务 · 可重试登录，或主动选择仅查看本机资料')}}
  timer=setInterval(tick,15000);addEventListener('online',()=>tick());document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
 }
 root.InsuranceSync={boot,configured,changed(){status(enabled?'本机已保存 · 等待同步':'仅本机保存 · 未同步');if(enabled)setTimeout(()=>tick(),0)},unlocked(){if(localOnly){status('仅本机保存 · 未同步');return}if(user){$('#syncDialog').close();setTimeout(()=>tick(true),0)}},stop(){enabled=false;engine?.stop();clearInterval(timer)}};
})(globalThis);
