(function(root){
 class SyncEngine {
  constructor({vault,remote,owner,hooks}){Object.assign(this,{vault,remote,owner,hooks});this.busy=false;this.stopped=false}
  stop(){this.stopped=true}
  guard(){if(this.stopped)throw Error('同步会话已结束');}
  check(local){if(local?.sync?.owner&&local.sync.owner!==this.owner)throw Error('本机资料属于另一个账号，请登录原账号。')}
  async tick(){if(this.busy||this.stopped)return;this.busy=true;try{
   let local=await this.vault.read();this.check(local);const meta=await this.remote.meta();this.guard();
   if(!meta){if(local?.sync?.version>0)throw Error('云端资料意外缺失，已暂停同步，未覆盖本机资料。');if(!this.vault.isUnlocked())return {status:'create'};await this.vault.bind(this.owner);local=await this.vault.read();return await this.push(local,0)}
   if(!local?.sync)return {status:'connect',version:meta.version};
   if(meta.version<local.sync.version)throw Error('云端版本回退，已暂停同步。');
   if(!this.vault.isUnlocked())return {status:'locked'};
   if(meta.version===local.sync.version){if(local.revision===local.sync.cleanRevision)return {status:'synced'};return await this.push(local,meta.version)}
   const remote=await this.remote.get();this.guard();const payload=this.vault.envelope(local);
   if(JSON.stringify(remote.payload)===JSON.stringify(payload)||['salt','iv','cipher'].every(k=>remote.payload[k]===payload[k])){await this.vault.acknowledge(this.owner,remote.version,local.revision);return {status:'synced'}}
   if(local.revision!==local.sync.cleanRevision)return {status:'conflict',version:remote.version};
   if(this.hooks.isEditing())return {status:'editing'};
   const state=await this.vault.receive(remote.payload,{owner:this.owner,version:remote.version,expectedRevision:local.revision,transform:this.hooks.validate});this.guard();this.hooks.apply(state);return {status:'synced'};
  }finally{this.busy=false}}
  async push(local,expected){this.guard();if(!this.vault.isUnlocked())return {status:'locked'};const version=await this.remote.put(expected,this.vault.envelope(local));this.guard();await this.vault.acknowledge(this.owner,version,local.revision);return {status:'synced'}}
  async connect(password){if(this.busy||this.stopped)throw Error('同步处理中，请稍后重试');this.busy=true;try{
   const local=await this.vault.read();this.check(local);if(local&&!this.vault.isUnlocked())throw Error('先解锁本机资料库，再连接云端资料，避免丢失本机记录。');
   const remote=await this.remote.get();this.guard();if(!remote)throw Error('云端还没有资料，请先在电脑创建并开启同步');
   const localState=this.hooks.current(),hasLocal=localState.records.length>0||localState.contracts.length>0;
   const state=await this.vault.receive(remote.payload,{owner:this.owner,version:remote.version,password,expectedRevision:local?.revision||0,dirty:hasLocal,transform:incoming=>{const valid=this.hooks.validate(incoming);return hasLocal?this.hooks.merge(valid,localState):valid}});
   this.guard();this.hooks.apply(state);return {status:hasLocal?'merged':'synced'};
  }finally{this.busy=false}}
 }
 root.SyncEngine=SyncEngine;if(typeof module!=='undefined')module.exports=SyncEngine;
})(globalThis);
