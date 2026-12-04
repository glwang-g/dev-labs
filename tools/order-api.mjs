import path from 'node:path';
import {orderApiEvidence} from '../lib/order-api-evidence.mjs';
import {orderApiWorkspace} from '../lib/order-api-workspace.mjs';
import {inspectOrderApiBaseline} from '../lib/order-api-verify.mjs';
import {orderApiLabs,orderApiPractice} from '../lib/curriculum.mjs';

const usage='用法：node tools/order-api.mjs labs | prepare|baseline|save|verify|practice|assess|retest|deliver|evidence 练习目录 | lab 根目录 Lab标识';
const [action,target,lab,...extra]=process.argv.slice(2);
try {
 let result;
 if(action==='labs'&&!target){
  result=orderApiLabs;
 }else{
  if(!target||extra.length||(action==='lab'?!lab:Boolean(lab)))throw new Error(usage);
  const directory=path.resolve(target);
  if(action==='prepare'){
   await orderApiWorkspace.prepare(directory);
   result={directory,ready:true};
  }else if(action==='lab')result=await orderApiWorkspace.openLab(directory,lab);
  else if(action==='save')result=await orderApiWorkspace.saveDraft(directory);
  else if(action==='baseline')result=await inspectOrderApiBaseline(directory);
  else if(action==='verify')result=await orderApiEvidence.run(directory,'training');
  else if(action==='assess')result=await orderApiEvidence.run(directory,'assessment');
  else if(action==='retest')result=await orderApiEvidence.run(directory,'retention');
  else if(action==='deliver')result=await orderApiEvidence.deliver(directory);
  else if(action==='practice'){
   const {records}=await orderApiEvidence.read(directory);
   const {lab}=await orderApiWorkspace.inspectDraft(directory);
   const previous=records.findLast(entry=>entry.mode==='training'&&entry.lab===lab);
   result={lab,exercises:(previous?.checks||[]).filter(check=>!check.passed)
    .map(({rule})=>({rule,task:orderApiPractice[rule]}))};
  }else if(action==='evidence'){
   const {records,issues,dueAt,available}=await orderApiEvidence.read(directory);
   result={records,dueAt,available,...(issues.length?{issues}:{})};
  }else throw new Error(usage);
 }
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
