import path from 'node:path';
import {inventoryRustLabs,orderApiLabs,orderBatchLabs,orderFileLabs,orderLaunchLabs,orderLifecycleLabs,orderOutboxLabs,orderReconciliationLabs,orderTraceLabs,orderWriteLabs} from './curriculum.mjs';
import {interruptedPractice} from './practice-runtime-diagnostic.mjs';

export const practiceCatalog={
 'order-launch':{title:'订单服务启动配置',labs:orderLaunchLabs},
 'order-api':{title:'订单 API 兼容迁移',labs:orderApiLabs},
 'order-file':{title:'订单文件迁移与恢复',labs:orderFileLabs},
 'order-trace':{title:'订单服务请求诊断',labs:orderTraceLabs},
 'order-write':{title:'订单写入与安全重试',labs:orderWriteLabs},
 'order-lifecycle':{title:'订单状态流转与审计',labs:orderLifecycleLabs},
 'order-batch':{title:'订单批量变更',labs:orderBatchLabs},
 'order-reconciliation':{title:'订单对账快照',labs:orderReconciliationLabs},
 'inventory-rust':{title:'Rust 库存迁移',labs:inventoryRustLabs},
 'order-outbox':{title:'订单事件投递与去重',labs:orderOutboxLabs}
};

function outcome(entry){
 if(interruptedPractice(entry))return 'interrupted';
 return entry?.passed===true?'passed':entry?.passed===false?'failed':'unstarted';
}

export const quotePracticePath=value=>"'"+value.replaceAll("'","'\\''")+"'";

function nextAction({track,status,labs,assessment,delivery,retention},directory){
 const last=labs.at(-1);
 const unfinished=labs.find(lab=>lab.status!=='passed');
 let action;
 if(status==='locked')action={id:'locked'};
 else if(status==='available')action={id:'prepare'};
 else if(assessment.status==='passed'){
  if(delivery.commit!==assessment.commit)action={id:'deliver',lab:last.id};
  else if(retention.status==='passed')action={id:'complete'};
  else if(retention.available)action={id:'retest',lab:last.id,...(retention.status==='interrupted'?{retry:true}:{})};
  else action={id:'scheduled',dueAt:retention.dueAt};
 }else if(assessment.status==='interrupted'){
  action={id:'assess',lab:last.id,retry:true};
 }else if(unfinished){
  action={id:{failed:'practice',interrupted:'verify'}[unfinished.status]??'lab',lab:unfinished.id};
 }else action={id:'assess',lab:last.id};
 if(!directory||!action.lab)return action;
 const commandDirectory=action.id==='lab'?directory:path.join(directory,'.devlabs-labs',action.lab);
 const shellPath=quotePracticePath(commandDirectory);
 return {...action,command:'node tools/'+track+'.mjs '+action.id+' '+shellPath+
  (action.id==='lab'?' '+action.lab:'')};
}

export function practiceJourney(track,{status,directory,records=[],issues=[],dueAt=null,available=false,regression,reason}){
 const definition=Object.hasOwn(practiceCatalog,track)?practiceCatalog[track]:null;
 if(!definition)throw new Error('未知工程练习。');
 const finalLab=definition.labs.at(-1).id;
 const labs=definition.labs.map(({id,title})=>{
  const attempts=records.filter(entry=>entry.mode==='training'&&entry.lab===id);
  return {id,title,status:outcome(attempts.at(-1)),everPassed:attempts.some(entry=>entry.passed===true)};
 });
 const assessments=records.filter(entry=>entry.mode==='assessment'&&entry.lab===finalLab);
 const assessment=assessments.findLast(entry=>entry.passed===true);
 const deliveries=records.filter(entry=>entry.mode==='delivery'&&
  assessments.some(result=>result.passed===true&&result.id===entry.assessment&&result.commit===entry.commit));
 const delivered=deliveries.at(-1);
 const retests=records.filter(entry=>entry.mode==='retention'&&entry.lab===finalLab);
 const latestRetest=retests.at(-1);
 const retest=interruptedPractice(latestRetest)?
  retests.findLast(entry=>!interruptedPractice(entry))??latestRetest:latestRetest;
 const progress={track,title:definition.title,status,labs,
  assessment:{status:assessment?'passed':outcome(assessments.at(-1)),commit:assessment?.commit??null},
  delivery:{status:delivered?'recorded':'unstarted',commit:delivered?.commit??null},
  retention:{status:outcome(retest),dueAt,available:Boolean(available)}};
 return {...progress,next:nextAction(progress,directory),...(regression?{regression}:{}),...(reason?{reason}:{}),
  ...(issues.length?{unreadableReceipts:issues.length}:{})};
}

const priority=['retest','deliver','verify','practice','assess','lab','prepare','scheduled','error','complete','locked'];

export async function collectPracticeJourney(read){
 const results=await Promise.allSettled(Object.keys(practiceCatalog).map(async track=>
  practiceJourney(track,await read(track))));
 return results.map((result,index)=>{
  if(result.status==='fulfilled')return result.value;
  const [track,definition]=Object.entries(practiceCatalog)[index];
  return {track,title:definition.title,status:'error',next:{id:'error'}};
 }).sort((a,b)=>priority.indexOf(a.next.id)-priority.indexOf(b.next.id)||
  (a.next.dueAt??'').localeCompare(b.next.dueAt??''));
}
