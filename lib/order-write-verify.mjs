import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {isDeepStrictEqual} from 'node:util';
import {orderWriteStarter,orderWriteWorkspace} from './order-write-workspace.mjs';

export async function verifyOrderWrite(directory,{mode='training'}={}){
 const draft=await orderWriteWorkspace.inspectDraft(directory);
 if(mode!=='training'&&(draft.lab!=='concurrent'||!draft.committed)){
  throw new Error('请保存最后一个 Lab 后再进行独立考核。');
 }
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-write-'));
 const file=path.join(root,'data','orders.json');
 const checks=[];
 const check=(rule,passes)=>checks.push({rule,passed:Boolean(passes)});
 const tag={training:'Fern',assessment:'Maple',retention:'Cedar'}[mode];
 const key={training:'request-one',assessment:'__proto__',retention:'toString'}[mode];
 const body={customer:tag,amount:mode==='retention'?Number.MAX_SAFE_INTEGER:0};
 const order={id:'order-1',...body};
 let child,closed,port;
 async function stop(){
  child?.kill('SIGKILL');
  await closed;
 }
 async function start(){
  child=spawn(process.execPath,['start.mjs'],{cwd:root,env:{PATH:process.env.PATH,ORDERS_PORT:'0'},
   stdio:['ignore','pipe','ignore']});
  closed=once(child,'close').catch(()=>[]);
  const lines=createInterface({input:child.stdout});
  try{
   const [line]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(3500)}),closed.then(()=>[])]);
   ({port}=JSON.parse(line??'{}'));
   return Number.isInteger(port)&&port>0&&port<=65535;
  }catch{return false;}finally{lines.close();}
 }
 async function query(key,payload){
  const response=await fetch('http://127.0.0.1:'+port+'/orders',payload===undefined?
   {signal:AbortSignal.timeout(2500)}:{method:'POST',headers:{'Idempotency-Key':key},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(2500)});
  return {status:response.status,body:await response.json(),replayed:response.headers.get('idempotency-replayed')};
 }
 const success=(result,expected,replayed)=>result.status===201&&result.replayed===String(replayed)&&
  isDeepStrictEqual(result.body,{order:expected});
 const list=async expected=>{
  const result=await query();
  return result.status===200&&isDeepStrictEqual(result.body,{orders:expected});
 };
 const finish=()=>({mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
  revision:createHash('sha256').update(draft.source).digest('hex'),
  passed:checks.every(item=>item.passed),checks});
 try{
  await fs.mkdir(path.dirname(file));
  for(const name of ['start.mjs','ledger.mjs'])await fs.copyFile(path.join(orderWriteStarter,name),path.join(root,name));
  await fs.writeFile(path.join(root,'submission.mjs'),draft.source);
  const active=await start();
  check('service-start',active);
  if(!active)return finish();
  const invalid=await query('bad key',body);
  const badOrder=await query(key,{...body,amount:-1});
  check('input-validation',invalid.status===400&&invalid.body.error==='INVALID_KEY'&&
   badOrder.status===400&&badOrder.body.error==='INVALID_ORDER'&&await list([]));
  const created=await query(key,body);
  check('first-write',success(created,order,false)&&await list([order]));
  const snapshot=await fs.readFile(file,'utf8').then(JSON.parse,()=>null);
  check('atomic-ledger',isDeepStrictEqual(snapshot,{version:1,orders:[order],receipts:[{key,index:0}]}));
  if(draft.lab==='submit')return finish();
  const replay=await query(key,{amount:body.amount,customer:' '+tag+' '});
  check('same-key-replay',success(replay,order,true)&&await list([order]));
  const conflict=await query(key,{...body,customer:tag+' Co'});
  check('key-conflict',conflict.status===409&&conflict.body.error==='KEY_CONFLICT'&&await list([order]));
  if(draft.lab==='replay')return finish();
  const duplicate={customer:tag+' Duplicate',amount:3};
  const separate={customer:tag+' Separate',amount:4};
  const parallel=await Promise.all([
   query('duplicate-key',duplicate),query('separate-key',separate),query('duplicate-key',duplicate),
   query('duplicate-key',duplicate),query('duplicate-key',duplicate)
  ]);
  const duplicates=[parallel[0],...parallel.slice(2)];
  const duplicateOrder=duplicates[0].body.order;
  const separateOrder=parallel[1].body.order;
  check('concurrent-writes',duplicateOrder&&separateOrder&&duplicateOrder.id!==separateOrder.id&&
   duplicateOrder.customer===duplicate.customer&&separateOrder.customer===separate.customer&&
   success(parallel[1],separateOrder,false)&&duplicates.filter(result=>success(result,duplicateOrder,false)).length===1&&
   duplicates.filter(result=>success(result,duplicateOrder,true)).length===3);
  const afterParallel=await query();
  const saved=afterParallel.body.orders;
  check('no-lost-writes',afterParallel.status===200&&saved?.length===3&&
   isDeepStrictEqual(saved[0],order)&&saved.some(item=>isDeepStrictEqual(item,duplicateOrder))&&
   saved.some(item=>isDeepStrictEqual(item,separateOrder)));
  if(!created.body.order||!saved)return finish();
  const original=await fs.readFile(file);
  if(mode==='retention'){
   await fs.rename(file,file+'.bak');
   await fs.mkdir(file);
  }else{
   await fs.writeFile(file,'invalid order ledger');
  }
  const retryBody={customer:tag+' Recovered',amount:5};
  const failed=await query('recover-key',retryBody);
  if(mode==='retention'){
   await fs.rmdir(file);
   await fs.rename(file+'.bak',file);
  }else{
   await fs.writeFile(file,original);
  }
  const recovered=await query('recover-key',retryBody);
  const lastOrder={id:'order-4',...retryBody};
  check('retry-after-failure',failed.status===503&&success(recovered,lastOrder,false)&&await list([...saved,lastOrder]));
  await stop();
  const restarted=await start();
  check('restart-replay',restarted&&success(await query(key,body),order,true)&&
   success(await query('recover-key',retryBody),lastOrder,true)&&await list([...saved,lastOrder]));
  if(mode==='assessment'&&restarted){
   const candidates=[{customer:tag+' Deposit',amount:17},{customer:tag+' Balance',amount:21}];
   const contenders=await Promise.all(candidates.map(candidate=>query('contested-key',candidate)));
   const winner=contenders.findIndex(result=>result.status===201);
   const losing=contenders.find(result=>result.status===409);
   if(winner>=0&&losing){
    const awarded={id:'order-5',...candidates[winner]};
    check('competing-payloads',success(contenders[winner],awarded,false)&&losing.body.error==='KEY_CONFLICT'&&
     success(await query('contested-key',candidates[winner]),awarded,true)&&await list([...saved,lastOrder,awarded]));
   }else check('competing-payloads',false);
  }
  return finish();
 }catch{
  check('exercise-runtime',false);
  return finish();
 }finally{
  await stop();
  await fs.rm(root,{recursive:true,force:true});
 }
}
