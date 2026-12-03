import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {withLocalHttpExercise} from './local-http-exercise.mjs';
import {orderLifecycleStarter,orderLifecycleWorkspace} from './order-lifecycle-workspace.mjs';
import {practiceRuntimeOutcome} from './practice-runtime-diagnostic.mjs';

export async function verifyOrderLifecycle(directory,options){
 return verifyOrderLifecycleDraft(await orderLifecycleWorkspace.inspectDraft(directory),options);
}

export async function verifyOrderLifecycleDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='audit'||!draft.committed)){
  throw new Error('请保存审计 Lab 后再进行独立考核。');
 }
 const ids={training:['order-first','order-cancel','order-race','order-adjust'],
  assessment:['trade-31','trade-67','trade-89','trade-94'],retention:['return-a','return-b','return-c','return-d']}[mode];
 const [first,cancelled,parallel,independent]=ids;
 const checks=[];
 const check=(rule,passes)=>checks.push({rule,passed:Boolean(passes)});

 return withLocalHttpExercise({
  starter:orderLifecycleStarter,files:['start.mjs','ledger.mjs'],sourceFile:'lifecycle.mjs',source:draft.source
 },async({file,start,query,diagnostic})=>{
  const finish=()=>({mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
   revision:createHash('sha256').update(draft.source).digest('hex'),
   ...practiceRuntimeOutcome(checks,diagnostic()),checks});
  const command=(id,action,expectedVersion)=>query('/orders/'+id+'/transition',{
   method:'POST',body:JSON.stringify({action,expectedVersion})
  });
  const order=id=>query('/orders/'+id);
  const history=id=>query('/orders/'+id+'/history');
  const error=(result,status,code)=>result.status===status&&result.body.error===code;
  const state=(status,version)=>({status,version});
  const event=(action,from,to,version)=>({action,from,to,version});
  const paid=event('capture','pending','paid',1);
  const voided=event('cancel','pending','cancelled',1);
  const refund=event('refund','paid','refunded',2);
  const matches=(result,expected)=>result.status===200&&isDeepStrictEqual(result.body,expected);
  const isChange=(result,entry)=>matches(result,{current:state(entry.to,entry.version),event:entry});
  try{
   await fs.writeFile(file,JSON.stringify({version:1,orders:ids.map(id=>({id,current:state('pending',0),events:[]}))}));
   const active=await start();
   check('service-start',active);
   if(!active)return finish();
   check('route-contract',error(await order('no-such-order'),404,'ORDER_NOT_FOUND')&&
    error(await query('/orders/'+first+'/transition'),405,'METHOD_NOT_ALLOWED'));
   check('command-validation',error(await command(first,'capture','0'),400,'INVALID_COMMAND')&&
    error(await command(first,'unknown',0),400,'INVALID_COMMAND')&&matches(await order(first),{id:first,...state('pending',0)}));
   const premature=await command(first,'refund',0);
   const completed=await command(first,'capture',0);
   const cancellation=await command(cancelled,'cancel',0);
   check('allowed-moves',isChange(completed,paid)&&isChange(cancellation,voided)&&
    matches(await order(first),{id:first,...state('paid',1)})&&matches(await order(cancelled),{id:cancelled,...state('cancelled',1)}));
   check('illegal-transition',error(premature,409,'ILLEGAL_TRANSITION')&&
    error(await command(cancelled,'capture',1),409,'ILLEGAL_TRANSITION'));
   if(draft.lab==='transition')return finish();
   const stale=await command(first,'cancel',0);
   check('stale-version',error(stale,409,'VERSION_CONFLICT')&&isDeepStrictEqual(stale.body.current,state('paid',1)));
   const race=await Promise.all([command(parallel,'capture',0),command(parallel,'cancel',0)]);
   const winner=race.find(result=>result.status===200);
   const loser=race.find(result=>error(result,409,'VERSION_CONFLICT'));
   const winningEvent=winner?.body.event;
   check('parallel-version',winner&&loser&&(isChange(winner,paid)||isChange(winner,voided))&&
    isDeepStrictEqual(loser.body.current,winner.body.current));
   const readStored=()=>fs.readFile(file,'utf8').then(JSON.parse);
   const persisted=(await readStored()).orders.find(item=>item.id===parallel);
   check('persisted-pair',winner&&isDeepStrictEqual(persisted,{id:parallel,current:winner.body.current,events:[winningEvent]}));
   if(draft.lab==='version')return finish();
   const after=await command(first,'refund',1);
   const audited={id:first,current:state('refunded',2),events:[paid,refund]};
   check('audit-rebuild',isChange(after,refund)&&matches(await history(first),audited)&&
    matches(await history(cancelled),{id:cancelled,current:state('cancelled',1),events:[voided]}));
   const restarted=await start();
   check('restart-audit',restarted&&matches(await order(first),{id:first,...audited.current})&&
    matches(await history(first),audited));
   if(!restarted)return finish();
   if(mode==='assessment'){
    const capture=await command(independent,'capture',0);
    const copies=await Promise.all([command(independent,'refund',1),command(independent,'refund',1)]);
    check('refund-race',isChange(capture,paid)&&copies.filter(result=>isChange(result,refund)).length===1&&
     copies.filter(result=>error(result,409,'VERSION_CONFLICT')).length===1&&
     matches(await history(independent),{...audited,id:independent}));
   }
   const damaged=await readStored();
   const damagedOrder=damaged.orders.find(item=>item.id===first);
   if(mode==='retention')damagedOrder.current.status='cancelled';
   else damagedOrder.events[0].from='cancelled';
   await fs.writeFile(file,JSON.stringify(damaged));
   const corrupted=await start();
   check(mode==='retention'?'retention-audit':'corrupt-audit',corrupted&&error(await history(first),503,'AUDIT_INCONSISTENT'));
   return finish();
  }catch{
   check('exercise-runtime',false);
   return finish();
  }
 });
}
