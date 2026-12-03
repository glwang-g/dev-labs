import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {withLocalHttpExercise} from './local-http-exercise.mjs';
import {previewOrderBatch} from './order-batch-contract.mjs';
import {rebuildOrderLifecycle} from './order-lifecycle-contract.mjs';
import {orderBatchShared,orderBatchStarter,orderBatchWorkspace} from './order-batch-workspace.mjs';
import {practiceRuntimeOutcome} from './practice-runtime-diagnostic.mjs';

export async function verifyOrderBatch(directory,options){
 return verifyOrderBatchDraft(await orderBatchWorkspace.inspectDraft(directory),options);
}

export async function verifyOrderBatchDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='overlap'||!draft.committed)){
  throw new Error('请保存批次竞争 Lab 后再进行独立考核。');
 }
 const prefix={training:'batch',assessment:'warehouse',retention:'night-shift'}[mode];
 const ids=Array.from({length:11},(_,index)=>prefix+'-'+(index+1));
 const checks=[];
 const check=(rule,passes)=>checks.push({rule,passed:Boolean(passes)});

 const extras=Object.fromEntries(await Promise.all(Object.entries(orderBatchShared).map(async([name,file])=>
  [name,await fs.readFile(file,'utf8')])));
 return withLocalHttpExercise({
  starter:orderBatchStarter,files:['start.mjs'],sourceFile:'batch.mjs',source:draft.source,extras
 },async({file,start,query,diagnostic})=>{
  const finish=()=>({mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
   revision:createHash('sha256').update(draft.source).digest('hex'),
   ...practiceRuntimeOutcome(checks,diagnostic()),checks});
  const command=(index,action,expectedVersion=0)=>({id:ids[index],action,expectedVersion});
  const request=(endpoint,data)=>query('/batches/'+endpoint,{method:'POST',body:JSON.stringify(data)});
  const preview=commands=>request('preview',{commands});
  const commit=(commands,token)=>request('commit',{commands,token});
  const order=index=>query('/orders/'+ids[index]);
  const snapshot=()=>fs.readFile(file,'utf8');
  const error=(result,status,code,index)=>result.status===status&&result.body.error===code&&
   (index===undefined||result.body.index===index);
  const before={version:1,orders:ids.map(id=>({id,current:{status:'pending',version:0},events:[]}))};
  const orderAt=async(index,status,version,eventCount)=>{
   const result=await order(index);
   return result.status===200&&result.body.current?.status===status&&result.body.current?.version===version&&
    result.body.events?.length===eventCount&&isDeepStrictEqual(rebuildOrderLifecycle(result.body.events),result.body.current);
  };
  try{
   const initial=JSON.stringify(before);
   await fs.writeFile(file,initial);
   const active=await start();
   check('service-start',active);
   if(!active)return finish();
   const first=[command(0,'capture'),command(1,'cancel')];
   const {status,...expected}=previewOrderBatch(before,first);
   const plan=await preview(first);
   const repeated=await preview(first);
   check('read-only-preview',status===200&&plan.status===200&&isDeepStrictEqual(plan,repeated)&&
    isDeepStrictEqual(plan.body,expected)&&await snapshot()===initial);
   check('invalid-preview',error(await preview([first[0],first[0]]),400,'DUPLICATE_ORDER',1)&&
    error(await preview([first[0],{...first[1],id:'missing'}]),404,'ORDER_NOT_FOUND',1)&&
    error(await preview([first[0],command(1,'refund')]),409,'ILLEGAL_TRANSITION',1)&&await snapshot()===initial);
   if(draft.lab==='preview')return finish();
   const badBinding=await commit([...first].reverse(),plan.body.token);
   check('preview-binding',error(badBinding,409,'PREVIEW_MISMATCH')&&await snapshot()===initial);
   const saved=await commit(first,plan.body.token);
   check('atomic-commit',saved.status===200&&isDeepStrictEqual(saved.body,expected)&&
    await orderAt(0,'paid',1,1)&&await orderAt(1,'cancelled',1,1));
   const staleBatch=[command(2,'capture'),command(3,'cancel')];
   const stalePlan=await preview(staleBatch);
   const other=[command(3,'capture')];
   const otherPlan=await preview(other);
   const written=await commit(other,otherPlan.body.token);
   const stateBeforeConflict=await snapshot();
   check('no-partial-write',written.status===200&&error(await commit(staleBatch,stalePlan.body.token),409,'VERSION_CONFLICT',1)&&
    await snapshot()===stateBeforeConflict&&await orderAt(2,'pending',0,0)&&await orderAt(3,'paid',1,1));
   if(draft.lab==='commit')return finish();
   if(mode==='retention'){
    const prepareRefund=[command(5,'capture')];
    const currentPreview=await preview(prepareRefund);
    check('refund-overlap-setup',(await commit(prepareRefund,currentPreview.body.token)).status===200);
   }
   const sharedLeft=mode==='retention'?command(5,'refund',1):command(5,'cancel');
   const sharedRight=mode==='retention'?command(5,'refund',1):command(5,'capture');
   const left=[command(4,'capture'),sharedLeft];
   const right=mode==='assessment'?[sharedRight,command(6,'cancel')]:[command(6,'cancel'),sharedRight];
   const [leftPlan,rightPlan]=await Promise.all([preview(left),preview(right)]);
   const results=await Promise.all([commit(left,leftPlan.body.token),commit(right,rightPlan.body.token)]);
   const leftWon=results[0].status===200;
   const conflictIndex=leftWon&&mode==='assessment'?0:1;
   const sharedStatus=mode==='retention'?'refunded':leftWon?'cancelled':'paid';
   const sharedVersion=mode==='retention'?2:1;
   check('overlapping-batches',results.filter(result=>result.status===200).length===1&&
    error(results[leftWon?1:0],409,'VERSION_CONFLICT',conflictIndex)&&
    await orderAt(4,leftWon?'paid':'pending',leftWon?1:0,leftWon?1:0)&&
    await orderAt(6,leftWon?'pending':'cancelled',leftWon?0:1,leftWon?0:1)&&
    await orderAt(5,sharedStatus,sharedVersion,sharedVersion));
   if(mode==='assessment'){
    const disjoint=[[command(7,'capture'),command(8,'cancel')],[command(9,'cancel'),command(10,'capture')]];
    const prepared=await Promise.all(disjoint.map(preview));
    const concurrent=await Promise.all(disjoint.map((batch,index)=>commit(batch,prepared[index].body.token)));
    check('disjoint-batches',concurrent.every(result=>result.status===200)&&await orderAt(7,'paid',1,1)&&
     await orderAt(8,'cancelled',1,1)&&await orderAt(9,'cancelled',1,1)&&await orderAt(10,'paid',1,1));
   }
   if(mode==='retention'){
    const refund=[command(0,'refund',1),command(3,'refund',1)];
    const refundPlan=await preview(refund);
    check('refund-batch',(await commit(refund,refundPlan.body.token)).status===200&&
     await orderAt(0,'refunded',2,2)&&await orderAt(3,'refunded',2,2));
   }
   const persisted=await Promise.all(ids.map((_,index)=>order(index)));
   const restarted=await start();
   check('restart-audit',restarted&&isDeepStrictEqual(await Promise.all(ids.map((_,index)=>order(index))),persisted)&&
    error(await commit(first,plan.body.token),409,'VERSION_CONFLICT',0));
   return finish();
  }catch{
   check('exercise-runtime',false);
   return finish();
  }
 });
}
