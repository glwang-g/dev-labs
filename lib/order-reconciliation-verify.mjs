import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {withLocalHttpExercise} from './local-http-exercise.mjs';
import {reconcileOrders} from './order-reconciliation-contract.mjs';
import {orderReconciliationStarter,orderReconciliationWorkspace} from './order-reconciliation-workspace.mjs';
import {practiceRuntimeOutcome} from './practice-runtime-diagnostic.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');

export async function verifyOrderReconciliation(directory,options){
 return verifyOrderReconciliationDraft(await orderReconciliationWorkspace.inspectDraft(directory),options);
}

export async function verifyOrderReconciliationDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='persist'||!draft.committed)){
  throw new Error('请保存对账报告 Lab 后再进行独立考核。');
 }
 const prefix={training:'orders',assessment:'regional',retention:'night'}[mode];
 const id=suffix=>prefix+'-'+suffix;
 const order=(suffix,amount,status='paid')=>({id:id(suffix),amount,status});
 const payment=(number,suffix,amount)=>({id:'pay-'+number,orderId:id(suffix),amount});
 const ledger={version:1,orders:[order('ok',Number.MAX_SAFE_INTEGER),order('absent',4),order('different',9),
  order('inactive',6,mode==='assessment'?'refunded':'cancelled'),order('repeated',8),order('small',Number.MAX_SAFE_INTEGER)]};
 const settlement={version:1,payments:[payment(1,'ok',Number.MAX_SAFE_INTEGER),payment(2,'different',7),
  payment(3,'inactive',6),payment(4,'repeated',5),payment(5,'repeated',3),payment(6,'unknown',11)]};
 const checks=[];
 const check=(rule,passes)=>checks.push({rule,passed:Boolean(passes)});

 return withLocalHttpExercise({
  starter:orderReconciliationStarter,files:['start.mjs','storage.mjs'],sourceFile:'reconciliation.mjs',source:draft.source
 },async({file,start,query,diagnostic})=>{
  const finish=()=>({mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
   revision:digest(draft.source),...practiceRuntimeOutcome(checks,diagnostic()),checks});
  const data=path.dirname(file);
  const source=async(orders,payments)=>{
   const left=JSON.stringify(orders),right=JSON.stringify(payments);
   await Promise.all([fs.writeFile(file,left),fs.writeFile(path.join(data,'payments.json'),right)]);
   return {orders:digest(left),payments:digest(right)};
  };
  const preview=()=>query('/reconciliation/preview');
  const latest=()=>query('/reconciliation/latest');
  const publish=()=>query('/reconciliation/report',{method:'POST'});
  const expected=reconcileOrders(ledger,settlement);
  const reportPath=path.join(data,'report.json');
  try{
   const input=await source(ledger,settlement);
   const active=await start();
   check('service-start',active);
   if(!active)return finish();
   const first=await preview();
   check('classify-differences',first.status===200&&isDeepStrictEqual(first.body.report?.differences,expected.differences));
   const duplicate={...settlement,payments:[...settlement.payments,settlement.payments[0]]};
   await source(ledger,duplicate);
   const rejected=await preview();
   check('duplicate-identities',rejected.status===422&&rejected.body.error==='DUPLICATE_PAYMENT'&&
    rejected.body.index===settlement.payments.length);
   if(draft.lab==='match')return finish();
   const reordered=await source({...ledger,orders:[...ledger.orders].reverse()},
    {...settlement,payments:[...settlement.payments].reverse()});
   const rerun=await preview();
   check('safe-totals',first.status===200&&isDeepStrictEqual(first.body.report?.totals,expected.totals));
   check('stable-report',rerun.status===200&&isDeepStrictEqual(rerun.body.report,expected)&&
    isDeepStrictEqual(rerun.body.source,reordered)&&!isDeepStrictEqual(reordered,input));
   if(draft.lab==='summarize')return finish();
   if(mode==='assessment'){
    check('independent-differences',rerun.body.report?.differences.some(item=>
     item.kind==='multiple-payments'&&item.expected===item.actual)&&rerun.body.report?.differences.some(item=>
     item.kind==='unexpected-payment'&&item.orderStatus==='refunded'));
   }
   const notFound=await latest();
   const saved=await publish();
   const initialReceipt={version:1,source:reordered,report:expected};
   const stored=await latest();
   const initialBytes=await fs.readFile(reportPath,'utf8');
   const edits=mode==='retention'?
    [{...ledger,orders:[...ledger.orders,order('extra',Number.MAX_SAFE_INTEGER)]},settlement]:
    [ledger,{...settlement,payments:[...settlement.payments,payment(7,'absent',4)]}];
   const replacement=await source(...edits);
   const stale=await latest();
   check('snapshot-binding',notFound.status===404&&saved.status===201&&isDeepStrictEqual(saved.body,initialReceipt)&&
    isDeepStrictEqual(stored.body,{freshness:'current',saved:initialReceipt})&&
    isDeepStrictEqual(stale.body,{freshness:'stale',saved:initialReceipt}));
   if(mode==='retention')await fs.writeFile(path.join(data,'payments.json'),'{bad');
   else await source(edits[0],{...edits[1],version:99});
   const failed=await publish();
   const unavailable=await latest();
   check('invalid-preserves-report',failed.status===(mode==='retention'?503:422)&&
    isDeepStrictEqual(unavailable.body,{freshness:'unavailable',saved:initialReceipt})&&
    await fs.readFile(reportPath,'utf8')===initialBytes);
   await source(...edits);
   const confirmed=await publish();
   const expectedReplacement={version:1,source:replacement,report:reconcileOrders(...edits)};
   const restarted=await start();
   check('restart-report',confirmed.status===201&&isDeepStrictEqual(confirmed.body,expectedReplacement)&&
    restarted&&isDeepStrictEqual((await latest()).body,{freshness:'current',saved:expectedReplacement}));
   return finish();
  }catch{
   check('exercise-runtime',false);
   return finish();
  }
 });
}
