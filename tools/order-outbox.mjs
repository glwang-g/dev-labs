import path from 'node:path';
import {orderOutboxEvidence} from '../lib/order-outbox-evidence.mjs';
import {orderOutboxWorkspace} from '../lib/order-outbox-workspace.mjs';
import {orderOutboxLabs,orderOutboxPractice} from '../lib/curriculum.mjs';
import {interruptedPractice,practiceRuntimeDiagnostic} from '../lib/practice-runtime-diagnostic.mjs';

const usage='用法：node tools/order-outbox.mjs labs | prepare|save|verify|practice|assess|retest|deliver|evidence 练习目录 | lab 根目录 Lab标识';
const [action,target,lab,...extra]=process.argv.slice(2);
try {
 let result;
 if(action==='labs'&&!target){
  result=orderOutboxLabs;
 }else{
  if(!target||extra.length||(action==='lab'?!lab:Boolean(lab)))throw new Error(usage);
  const directory=path.resolve(target);
  if(action==='prepare'){
   await orderOutboxWorkspace.prepare(directory);
   result={directory,ready:true};
  }else if(action==='lab')result=await orderOutboxWorkspace.openLab(directory,lab);
  else if(action==='save')result=await orderOutboxWorkspace.saveDraft(directory);
  else if(action==='verify')result=await orderOutboxEvidence.run(directory,'training');
  else if(action==='assess')result=await orderOutboxEvidence.run(directory,'assessment');
  else if(action==='retest')result=await orderOutboxEvidence.run(directory,'retention');
  else if(action==='deliver')result=await orderOutboxEvidence.deliver(directory);
  else if(action==='practice'){
   const {records}=await orderOutboxEvidence.read(directory);
   const {lab}=await orderOutboxWorkspace.inspectDraft(directory);
   const previous=records.findLast(entry=>entry.mode==='training'&&entry.lab===lab);
   result=interruptedPractice(previous)?{lab,retry:'verify',exercises:[],
    diagnostic:practiceRuntimeDiagnostic(previous.diagnostic.reason)}:{lab,exercises:(previous?.checks||[]).filter(check=>!check.passed)
    .map(({rule})=>({rule,task:orderOutboxPractice[rule]}))};
  }else if(action==='evidence'){
   const {records,issues,dueAt,available}=await orderOutboxEvidence.read(directory);
   result={records,dueAt,available,...(issues.length?{issues}:{})};
  }else throw new Error(usage);
 }
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
