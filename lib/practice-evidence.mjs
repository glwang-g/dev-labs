import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {readPracticeReceipt,readPracticeReceipts} from './practice-receipts.mjs';
import {inspectPracticeTrackEnvironment} from './practice-ruleset.mjs';

const week=7*24*60*60*1000;

export function createPracticeEvidence(workspace,verify,{track}={}){
 async function read(directory,now=Date.now()){
  const location=await workspace.evidenceDirectory(directory);
  const {records,issues}=await readPracticeReceipts(location);
  const qualification=records.find(item=>item.mode==='assessment'&&item.passed);
  const scheduled=qualification?new Date(Date.parse(qualification.at)+week):null;
  const due=scheduled&&Number.isFinite(scheduled.getTime())?scheduled.getTime():null;
  return {location,records,issues,dueAt:due===null?null:new Date(due).toISOString(),available:due!==null&&now>=due};
 }

 async function run(directory,mode){
  const evidence=await read(directory);
  if(mode==='retention'&&!evidence.available)throw new Error('独立迁移通过七天后开放延迟复测。');
  const environment=track?await inspectPracticeTrackEnvironment(track):null;
  const result=await verify(directory,{mode});
  const id=randomUUID();
  const entry={...result,id,at:new Date().toISOString(),...(environment?{environment}:{})};
  await fs.mkdir(evidence.location,{recursive:true});
  const pending=path.join(evidence.location,id+'.pending');
  try{
   await fs.writeFile(pending,JSON.stringify(entry)+'\n',{flag:'wx',mode:0o600});
   await fs.rename(pending,path.join(evidence.location,id+'.json'));
  }finally{await fs.rm(pending,{force:true});}
  return entry;
 }

 async function deliver(directory){
  const draft=await workspace.inspectDelivery(directory);
  const evidence=await read(directory);
  const previous=evidence.records.find(entry=>entry.mode==='delivery'&&entry.commit===draft.commit);
  if(previous)return previous;
  const qualification=evidence.records.find(entry=>entry.mode==='assessment'&&entry.passed&&entry.commit===draft.commit);
  if(!qualification)throw new Error('当前提交尚未通过独立迁移验收。');
  const id='delivery-'+draft.commit;
  const entry={id,mode:'delivery',at:new Date().toISOString(),commit:draft.commit,assessment:qualification.id};
  const target=path.join(evidence.location,id+'.json');
  const pending=path.join(evidence.location,randomUUID()+'.pending');
  try{
   await fs.writeFile(pending,JSON.stringify(entry)+'\n',{flag:'wx',mode:0o600});
   try{await fs.link(pending,target);}
   catch(error){
    if(error.code!=='EEXIST')throw error;
    const {record}=await readPracticeReceipt(evidence.location,id+'.json');
    if(!record)throw new Error('该提交的交付回执不可读取。');
    return record;
   }
  }finally{await fs.rm(pending,{force:true});}
  return entry;
 }
 return {read,run,deliver};
}
