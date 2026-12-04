import path from 'node:path';
import {orderBatchEvidence} from '../lib/order-batch-evidence.mjs';
import {orderBatchWorkspace} from '../lib/order-batch-workspace.mjs';
import {orderBatchLabs,orderBatchPractice} from '../lib/curriculum.mjs';
import {interruptedPractice,practiceRuntimeDiagnostic} from '../lib/practice-runtime-diagnostic.mjs';

const usage='用法：node tools/order-batch.mjs labs | prepare|save|verify|practice|assess|retest|deliver|evidence 练习目录 | lab 根目录 Lab标识';
const [action,target,lab,...extra]=process.argv.slice(2);
try {
 let result;
 if(action==='labs'&&!target){
  result=orderBatchLabs;
 }else{
  if(!target||extra.length||(action==='lab'?!lab:Boolean(lab)))throw new Error(usage);
  const directory=path.resolve(target);
  if(action==='prepare'){
   await orderBatchWorkspace.prepare(directory);
   result={directory,ready:true};
  }else if(action==='lab')result=await orderBatchWorkspace.openLab(directory,lab);
  else if(action==='save')result=await orderBatchWorkspace.saveDraft(directory);
  else if(action==='verify')result=await orderBatchEvidence.run(directory,'training');
  else if(action==='assess')result=await orderBatchEvidence.run(directory,'assessment');
  else if(action==='retest')result=await orderBatchEvidence.run(directory,'retention');
  else if(action==='deliver')result=await orderBatchEvidence.deliver(directory);
  else if(action==='practice'){
   const {records}=await orderBatchEvidence.read(directory);
   const {lab}=await orderBatchWorkspace.inspectDraft(directory);
   const previous=records.findLast(entry=>entry.mode==='training'&&entry.lab===lab);
   result=interruptedPractice(previous)?{lab,retry:'verify',exercises:[],
    diagnostic:practiceRuntimeDiagnostic(previous.diagnostic.reason)}:{lab,exercises:(previous?.checks||[]).filter(check=>!check.passed)
    .map(({rule})=>({rule,task:orderBatchPractice[rule]}))};
  }else if(action==='evidence'){
   const {records,issues,dueAt,available}=await orderBatchEvidence.read(directory);
   result={records,dueAt,available,...(issues.length?{issues}:{})};
  }else throw new Error(usage);
 }
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
