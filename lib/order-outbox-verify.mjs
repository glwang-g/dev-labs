import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {withLocalHttpExercise} from './local-http-exercise.mjs';
import {orderOutboxStarter,orderOutboxWorkspace} from './order-outbox-workspace.mjs';
import {practiceRuntimeOutcome} from './practice-runtime-diagnostic.mjs';

export async function verifyOrderOutbox(directory,options){
 return verifyOrderOutboxDraft(await orderOutboxWorkspace.inspectDraft(directory),options);
}

export async function verifyOrderOutboxDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='recover'||!draft.committed)){
  throw new Error('请保存投递恢复 Lab 后再进行独立考核。');
 }
 const prefix={training:'checkout',assessment:'counter',retention:'night-shift'}[mode];
 const first={id:prefix+'-pay',orderId:prefix+'-a',orderVersion:1,kind:'order.paid'};
 const later={id:prefix+'-later',orderId:first.orderId,orderVersion:3,kind:'order.refunded'};
 const parallel={id:prefix+'-other',orderId:prefix+'-b',orderVersion:2,kind:'order.cancelled'};
 const checks=[];
 const check=(rule,passes)=>checks.push({rule,passed:Boolean(passes)});
 return withLocalHttpExercise({
  starter:orderOutboxStarter,files:['start.mjs','storage.mjs'],sourceFile:'outbox.mjs',source:draft.source
 },async({start,query,diagnostic})=>{
  const finish=()=>({mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
   revision:createHash('sha256').update(draft.source).digest('hex'),...practiceRuntimeOutcome(checks,diagnostic()),checks});
  const post=(route,body)=>query(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const enqueue=event=>post('/outbox',event);
  const dispatch=(now,fault)=>post('/outbox/dispatch',{now,fault});
  const queue=async()=>(await query('/outbox')).body;
  const receipts=async()=>(await query('/receipts')).body.receipts;
  const delivered=(reply,event)=>reply.status===200&&reply.body.eventId===event.id&&reply.body.outcome==='delivered';
  const idle=reply=>reply.status===200&&reply.body.eventId===null&&reply.body.outcome==='idle';
  const retry=(reply,event)=>reply.status===200&&reply.body.eventId===event.id&&reply.body.outcome==='retry';
  try{
   const active=await start();
   check('service-start',active);
   if(!active)return finish();
   const created=await enqueue(first);
   const replay=await enqueue({...first,extra:true});
   const conflict=await enqueue({...first,kind:'order.refunded'});
   const stale=await enqueue({...first,id:prefix+'-stale'});
   const invalid=await enqueue({...first,orderVersion:0});
   check('event-identity',created.status===201&&created.body.replayed===false&&isDeepStrictEqual(created.body.event,first)&&
    replay.status===200&&replay.body.replayed===true&&conflict.status===409&&conflict.body.error==='EVENT_ID_CONFLICT');
   check('event-version',stale.status===409&&stale.body.error==='ORDER_EVENT_VERSION_CONFLICT'&&invalid.status===400&&
    isDeepStrictEqual(await queue(),{version:1,items:[{event:first,attempts:0,nextAt:0,deliveredAt:null}]}));
   if(draft.lab==='identity')return finish();

   const submitted=await Promise.all([enqueue(later),enqueue(parallel)]);
   const now=mode==='training'?100:mode==='assessment'?3600:7200;
   const initialFault=mode==='assessment'?'disconnect':
    mode==='training'&&draft.lab==='recover'?'mismatch':'reject';
   const failed=await dispatch(now,initialFault);
   const waiting=await queue();
   check('retry-backoff',retry(failed,first)&&waiting.items?.[0]?.attempts===1&&
    waiting.items[0].nextAt===now+1000&&waiting.items[0].deliveredAt===null);
   if(initialFault==='disconnect'){
    check('acknowledgement-lost',isDeepStrictEqual(await receipts(),[first])&&waiting.items?.[0]?.deliveredAt===null);
   }
   if(initialFault==='mismatch'){
    check('acknowledgement-identity',retry(failed,first)&&isDeepStrictEqual(await receipts(),[first]));
   }
   const other=await dispatch(now+1);
   const blocked=await dispatch(now+999);
   check('order-sequence',submitted.every(reply=>reply.status===201)&&delivered(other,parallel)&&idle(blocked));
   let due=now+1000;
   if(mode==='retention'){
    const second=await dispatch(due,'disconnect');
    const backedOff=await queue();
    due+=2000;
    check('retention-backoff',retry(second,first)&&backedOff.items?.[0]?.attempts===2&&backedOff.items[0].nextAt===due&&
     isDeepStrictEqual(await receipts(),[parallel,first]));
   }
   if(draft.lab==='recover'){
    const state=await queue(),before=await receipts();
    const restarted=await start();
    check('restart-delivery',restarted&&isDeepStrictEqual(await queue(),state)&&
     isDeepStrictEqual(await receipts(),before)&&idle(await dispatch(due-1)));
    if(!restarted)return finish();
   }
   const retried=await dispatch(due);
   const followed=await dispatch(due);
   const settled=await queue();
   const expectedReceipts=initialFault==='reject'?[parallel,first,later]:[first,parallel,later];
   check('receiver-dedupe',delivered(retried,first)&&delivered(followed,later)&&
    isDeepStrictEqual(await receipts(),expectedReceipts)&&idle(await dispatch(due+1))&&
    settled.items?.length===3&&settled.items.every(item=>item.deliveredAt!==null)&&
    settled.items[0].attempts===(mode==='retention'?3:2));
   return finish();
  }catch{
   check('exercise-runtime',false);
   return finish();
  }
 });
}
