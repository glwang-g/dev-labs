import path from 'node:path';
import {orderFileEvidence} from '../lib/order-file-evidence.mjs';
import {orderFileWorkspace} from '../lib/order-file-workspace.mjs';
import {orderFileLabs,orderFilePractice} from '../lib/curriculum.mjs';

const usage='用法：node tools/order-file.mjs labs | prepare|save|verify|practice|assess|retest|deliver|evidence 练习目录 | lab 根目录 Lab标识';
const [action,target,lab,...extra]=process.argv.slice(2);
try {
 let result;
 if(action==='labs'&&!target){
  result=orderFileLabs;
 }else{
  if(!target||extra.length||(action==='lab'?!lab:Boolean(lab)))throw new Error(usage);
  const directory=path.resolve(target);
  if(action==='prepare'){
   await orderFileWorkspace.prepare(directory);
   result={directory,ready:true};
  }else if(action==='lab')result=await orderFileWorkspace.openLab(directory,lab);
  else if(action==='save')result=await orderFileWorkspace.saveDraft(directory);
  else if(action==='verify')result=await orderFileEvidence.run(directory,'training');
  else if(action==='assess')result=await orderFileEvidence.run(directory,'assessment');
  else if(action==='retest')result=await orderFileEvidence.run(directory,'retention');
  else if(action==='deliver')result=await orderFileEvidence.deliver(directory);
  else if(action==='practice'){
   const {records}=await orderFileEvidence.read(directory);
   const {lab}=await orderFileWorkspace.inspectDraft(directory);
   const previous=records.findLast(entry=>entry.mode==='training'&&entry.lab===lab);
   result={lab,exercises:(previous?.checks||[]).filter(check=>!check.passed)
    .map(({rule})=>({rule,task:orderFilePractice[rule]}))};
  }else if(action==='evidence'){
   const {records,issues,dueAt,available}=await orderFileEvidence.read(directory);
   result={records,dueAt,available,...(issues.length?{issues}:{})};
  }else throw new Error(usage);
 }
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
