/* Independent account and ciphertext-only Cloudflare sync. */
(function(root){
 let client,engine,user,enabled=false,timer,generation=0,pending=false,auth;
 const $=s=>document.querySelector(s),config=root.INSURANCE_SYNC_CONFIG||{};
 const configured=()=>/^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(config.url||'');
 function status(text){$('#syncStatus').textContent=text;$('#syncMessage').textContent=text}
 function enabledKey(){return 'insurance-sync-enabled:'+config.url+':'+user.id}
 function createEngine(){engine?.stop();client=auth.client();const active=client;client.onProgress=text=>{if(client===active&&enabled)status(text)};engine=new SyncEngine({vault:PrivateVault,owner:config.url+'#'+user.id,hooks:root.insuranceSyncHooks,remote:client})}
 async function tick(){if(!enabled||!engine||document.hidden)return;const current=engine;try{const result=await current.tick();if(current!==engine||!result)return;pending=['connect','conflict'].includes(result.status);$('#syncConnect').hidden=!pending;
 const messages={synced:'已同步 · 云端只存加密资料',connect:'已找到云端资料：输入原资料库密码，在本机解密连接。',conflict:'两端都有修改：自动覆盖已暂停。请合并，两端不同版本都会保留。',locked:'资料库已锁定，解锁后继续同步',create:'此账号尚无云端资料，请先创建本机资料库',editing:'云端有更新，关闭正在编辑的窗口后自动读取'};status(messages[result.status]||'正在同步');
 }catch(e){if(current===engine){if(e.status===401){auth.expire();onSession(null)}status(e.message)}}}
 async function start(){if(!user)return;enabled=true;localStorage.setItem(enabledKey(),'true');createEngine();await tick()}
 function show(){const d=$('#syncDialog');if(!d.open)d.showModal()}
 function onSession(session){generation++;engine?.stop();engine=null;user=session?.user||null;$('#syncIdentity').textContent=user?'已登录：'+(user.username||'当前账号'):'使用自己的用户名与登录密码';$('#syncAuth').hidden=!!user;$('#syncAccount').hidden=!user;$('#syncConnect').hidden=true;enabled=!!user&&localStorage.getItem(enabledKey())==='true';if(enabled){createEngine();tick()}else status(user?'已登录，点击开启加密同步':'未登录 · 资料仍保存在本机')}
 async function boot(){
  $('#openSync').onclick=show;$('#vaultSync').onclick=show;$('#syncNow').onclick=tick;$('#enableSync').onclick=()=>start().catch(e=>status(e.message));
  $('#syncRegister').onchange=()=>{$('#syncInviteLabel').hidden=!$('#syncRegister').checked;$('#syncLoginPassword').autocomplete=$('#syncRegister').checked?'new-password':'current-password';$('#sendSyncCode').textContent=$('#syncRegister').checked?'创建独立账号':'登录'};
  $('#syncLogin').onsubmit=async e=>{e.preventDefault();const b=$('#sendSyncCode');b.disabled=true;try{const session=await auth.login($('#syncUsername').value,$('#syncLoginPassword').value,$('#syncRegister').checked,$('#syncInvite').value.trim());$('#syncLoginPassword').value='';$('#syncInvite').value='';onSession(session)}catch(e){status(e.message)}finally{b.disabled=false}};
  $('#syncConnect').onsubmit=async e=>{e.preventDefault();const b=$('#connectSync');b.disabled=true;const password=$('#syncPassword').value;$('#syncPassword').value='';try{if(!$('#syncMergeConsent').checked)throw Error('请确认保留并合并不同版本');const current=engine;await current.connect(password);if(current!==engine)return;$('#syncConnect').hidden=true;$('#syncMergeConsent').checked=false;pending=false;status('云端资料已在本机解密；正在同步合并结果');await tick()}catch(e){status(e.message)}finally{b.disabled=false}};
  $('#syncSignOut').onclick=async()=>{if(user)localStorage.removeItem(enabledKey());enabled=false;engine?.stop();engine=null;generation++;PrivateVault.lock();try{await auth.logout()}finally{ContractUI.lock()}};
  $('#syncDialog').addEventListener('close',()=>{$('#syncPassword').value='';$('#syncLoginPassword').value='';$('#syncInvite').value='';$('#syncMergeConsent').checked=false});
  if(!configured()){status('加密同步待接入 · 本机功能可正常使用');$('#syncAuth').hidden=true;$('#syncAccount').hidden=true;$('#syncSetupNotice').hidden=false;return}
  auth=new AccountAuth(config.url);
  try{onSession(await auth.restore())}catch(e){onSession(null);status('暂时无法检查登录状态，可联网后重新登录。本机资料可正常使用。')}
  timer=setInterval(tick,15000);addEventListener('online',tick);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
 }
 root.InsuranceSync={boot,changed(){if(enabled)setTimeout(tick,0)},unlocked(){if(enabled)setTimeout(tick,0)},stop(){enabled=false;engine?.stop();clearInterval(timer)}};
})(globalThis);
