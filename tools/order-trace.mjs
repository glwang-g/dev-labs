import path from 'node:path';
import {orderTraceEvidence} from '../lib/order-trace-evidence.mjs';
import {orderTraceWorkspace} from '../lib/order-trace-workspace.mjs';
import {orderTraceLabs,orderTracePractice} from '../lib/curriculum.mjs';

const usage='用法：node tools/order-trace.mjs labs | prepare|save|verify|practice|assess|retest|deliver|evidence 练习目录 | lab 根目录 Lab标识';
const [action,target,lab,...extra]=process.argv.slice(2);
try {
 let result;
 if(action==='labs'&&!target){
  result=orderTraceLabs;
 }else{
  if(!target||extra.length||(action==='lab'?!lab:Boolean(lab)))throw new Error(usage);
  const directory=path.resolve(target);
  if(action==='prepare'){
   await orderTraceWorkspace.prepare(directory);
   result={directory,ready:true};
  }else if(action==='lab')result=await orderTraceWorkspace.openLab(directory,lab);
  else if(action==='save')result=await orderTraceWorkspace.saveDraft(directory);
  else if(action==='verify')result=await orderTraceEvidence.run(directory,'training');
  else if(action==='assess')result=await orderTraceEvidence.run(directory,'assessment');
  else if(action==='retest')result=await orderTraceEvidence.run(directory,'retention');
  else if(action==='deliver')result=await orderTraceEvidence.deliver(directory);
  else if(action==='practice'){
   const {records}=await orderTraceEvidence.read(directory);
   const {lab}=await orderTraceWorkspace.inspectDraft(directory);
   const previous=records.findLast(entry=>entry.mode==='training'&&entry.lab===lab);
   result={lab,exercises:(previous?.checks||[]).filter(check=>!check.passed)
    .map(({rule})=>({rule,task:orderTracePractice[rule]}))};
  }else if(action==='evidence'){
   const {records,issues,dueAt,available}=await orderTraceEvidence.read(directory);
   result={records,dueAt,available,...(issues.length?{issues}:{})};
  }else throw new Error(usage);
 }
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
