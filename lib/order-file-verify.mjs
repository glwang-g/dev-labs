import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {isDeepStrictEqual} from 'node:util';
import {digest} from '../templates/order-file/atomic.mjs';
import {indexOrders} from './order-file-contract.mjs';
import {orderFileStarter,orderFileWorkspace} from './order-file-workspace.mjs';
import {runLocalCommand} from './local-command.mjs';

export async function verifyOrderFile(directory,options){
 return verifyOrderFileDraft(await orderFileWorkspace.inspectDraft(directory),options);
}

export async function verifyOrderFileDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='recover'||!draft.committed)){
  throw new Error('请保存恢复 Lab 的版本后再进行独立考核。');
 }
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-file-'));
 const data=path.join(root,'data');
 const file=path.join(data,'orders.json');
 const checks=[];
 const check=(rule,passes)=>checks.push({rule,passed:Boolean(passes)});
 const order=(id,amount)=>({id,amount,customer:mode==='retention'?'周 + 吴':'Ada',status:'paid'});
 const orders=mode==='training'?[order(10,4),order('x',2),order(2,1)]:
  [order('__proto__',12),order(100,3),order('北区',0),{...order(7,8),status:'cancelled'}];
 const original=JSON.stringify(orders)+'\n';
 const revision=digest(original);
 const alternate=JSON.stringify([order('new',5)]);
 const indexed=indexOrders(orders);
 let child,closed,lines;
 async function run(...args){
  const result=await runLocalCommand(process.execPath,['start.mjs',...args],{cwd:root,timeout:3000});
  try{return {exit:result.code,...JSON.parse(result.output)};}catch{return {exit:result.code};}
 }
 function finish(){
  return {mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
   revision:digest(draft.source),passed:checks.every(item=>item.passed),checks};
 }
 try{
  await fs.mkdir(data);
  for(const name of ['start.mjs','atomic.mjs'])await fs.copyFile(path.join(orderFileStarter,name),path.join(root,name));
  await fs.writeFile(path.join(root,'migration.mjs'),draft.source);
  await fs.writeFile(file,original);
  child=spawn(process.execPath,['start.mjs'],{cwd:root,env:{PATH:process.env.PATH,ORDERS_PORT:'0'},
   stdio:['ignore','pipe','ignore']});
  closed=once(child,'close').catch(()=>[]);
  lines=createInterface({input:child.stdout});
  let port;
  try{
   const [line]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(3000)}),closed.then(()=>[])]);
   ({port}=JSON.parse(line??'{}'));
  }catch{}
  if(!Number.isInteger(port)||port<1||port>65535){check('legacy-http',false);return finish();}
  async function get(status,body){
   try{
    const response=await fetch('http://127.0.0.1:'+port+'/orders',{signal:AbortSignal.timeout(2000)});
    return response.status===status&&isDeepStrictEqual(await response.json(),body);
   }catch{return false;}
  }
  check('legacy-http',await get(200,orders));
  await fs.writeFile(file,JSON.stringify(indexed));
  check('indexed-http',await get(200,orders));
  await fs.writeFile(file,JSON.stringify({...indexed,orderIds:indexed.orderIds.slice(1)}));
  check('invalid-index',await get(500,{error:'DATA_INDEX'}));
  if(mode==='retention'){
   await fs.writeFile(file,JSON.stringify(indexOrders([])));
   check('empty-index',await get(200,[]));
  }
  await fs.writeFile(file,'not json');
  check('invalid-json',await get(500,{error:'DATA_JSON'}));
  if(draft.lab==='read')return finish();

  await fs.writeFile(file,original);
  const plan=await run('preview');
  check('readonly-preview',plan.exit===0&&plan.from===1&&plan.to===2&&plan.rows===orders.length&&
   plan.revision===revision&&await fs.readFile(file,'utf8')===original&&(await fs.readdir(data)).length===1);
  await fs.writeFile(file,alternate);
  const stale=await run('migrate',revision);
  check('stale-migration',stale.exit===1&&stale.code==='DATA_CHANGED'&&await fs.readFile(file,'utf8')===alternate);
  await fs.writeFile(file,original);
  const backup=file+'.'+revision+'.bak';
  if(mode==='assessment'){
   await fs.writeFile(path.join(data,'.orders.json.interrupted.tmp'),'{"version":2');
   check('abandoned-staging',await get(200,orders)&&await fs.readFile(file,'utf8')===original);
   await fs.writeFile(backup,alternate);
   const blocked=await run('migrate',revision);
   check('reject-poisoned-migration-backup',blocked.exit===1&&blocked.code==='DATA_BACKUP'&&await fs.readFile(file,'utf8')===original);
   await fs.unlink(backup);
  }
  if(mode==='retention')await fs.writeFile(backup,original);
  const migrated=await run('migrate',revision);
  const updated=await fs.readFile(file,'utf8');
  const backupBytes=await fs.readFile(backup,'utf8').catch(()=>null);
  let updatedDocument;
  try{updatedDocument=JSON.parse(updated);}catch{}
  check('atomic-migration',migrated.exit===0&&migrated.changed&&migrated.backup===revision&&
   backupBytes===original&&migrated.revision===digest(updated)&&isDeepStrictEqual(updatedDocument,indexed)&&await get(200,orders));
  const before=await fs.readdir(data);
  const repeat=await run('migrate',digest(updated));
  check('repeat-migration',repeat.exit===0&&repeat.changed===false&&await fs.readFile(file,'utf8')===updated&&
   isDeepStrictEqual(await fs.readdir(data),before));
  if(draft.lab==='migrate')return finish();
  await fs.writeFile(file,alternate);
  const staleRestore=await run('restore',digest(updated),revision);
  check('reject-stale-recovery',staleRestore.exit===1&&staleRestore.code==='DATA_CHANGED'&&await fs.readFile(file,'utf8')===alternate);
  await fs.writeFile(file,updated);
  await fs.writeFile(backup,alternate);
  const damaged=await run('restore',digest(updated),revision);
  check('reject-corrupt-backup',damaged.exit===1&&damaged.code==='DATA_BACKUP'&&await fs.readFile(file,'utf8')===updated);
  await fs.writeFile(backup,original);
  const restored=await run('restore',digest(updated),revision);
  check('recover-http',restored.exit===0&&restored.revision===revision&&await fs.readFile(file,'utf8')===original&&await get(200,orders));
  return finish();
 }finally{
  lines?.close();
  child?.kill('SIGKILL');
  await closed;
  await fs.rm(root,{recursive:true,force:true});
 }
}
