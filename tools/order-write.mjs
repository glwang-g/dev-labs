import path from 'node:path';
import {orderWriteEvidence} from '../lib/order-write-evidence.mjs';
import {orderWriteWorkspace} from '../lib/order-write-workspace.mjs';
import {orderWriteLabs,orderWritePractice} from '../lib/curriculum.mjs';
import {interruptedPractice,practiceRuntimeDiagnostic} from '../lib/practice-runtime-diagnostic.mjs';

const usage='用法：node tools/order-write.mjs labs | prepare|save|verify|practice|assess|retest|deliver|evidence 练习目录 | lab 根目录 Lab标识';
const [action,target,lab,...extra]=process.argv.slice(2);
try {
 let result;
 if(action==='labs'&&!target){
  result=orderWriteLabs;
 }else{
  if(!target||extra.length||(action==='lab'?!lab:Boolean(lab)))throw new Error(usage);
  const directory=path.resolve(target);
  if(action==='prepare'){
   await orderWriteWorkspace.prepare(directory);
   result={directory,ready:true};
  }else if(action==='lab')result=await orderWriteWorkspace.openLab(directory,lab);
  else if(action==='save')result=await orderWriteWorkspace.saveDraft(directory);
  else if(action==='verify')result=await orderWriteEvidence.run(directory,'training');
  else if(action==='assess')result=await orderWriteEvidence.run(directory,'assessment');
  else if(action==='retest')result=await orderWriteEvidence.run(directory,'retention');
  else if(action==='deliver')result=await orderWriteEvidence.deliver(directory);
  else if(action==='practice'){
   const {records}=await orderWriteEvidence.read(directory);
   const {lab}=await orderWriteWorkspace.inspectDraft(directory);
   const previous=records.findLast(entry=>entry.mode==='training'&&entry.lab===lab);
   result=interruptedPractice(previous)?{lab,retry:'verify',exercises:[],
    diagnostic:practiceRuntimeDiagnostic(previous.diagnostic.reason)}:{lab,exercises:(previous?.checks||[]).filter(check=>!check.passed)
    .map(({rule})=>({rule,task:orderWritePractice[rule]}))};
  }else if(action==='evidence'){
   const {records,issues,dueAt,available}=await orderWriteEvidence.read(directory);
   result={records,dueAt,available,...(issues.length?{issues}:{})};
  }else throw new Error(usage);
 }
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
