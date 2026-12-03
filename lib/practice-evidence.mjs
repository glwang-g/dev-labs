import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const week=7*24*60*60*1000;

export function createPracticeEvidence(workspace,verify){
 async function read(directory,now=Date.now()){
  const location=await workspace.evidenceDirectory(directory);
  const names=await fs.readdir(location).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
  const records=await Promise.all(names.filter(name=>/^(?:[a-f0-9-]{36}|delivery-[a-f0-9]{40,64})\.json$/.test(name))
   .map(async name=>JSON.parse(await fs.readFile(path.join(location,name),'utf8'))));
  records.sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
  const qualification=records.find(item=>item.mode==='assessment'&&item.passed);
  const due=qualification?Date.parse(qualification.at)+week:null;
  return {location,records,dueAt:due===null?null:new Date(due).toISOString(),available:due!==null&&now>=due};
 }

 async function run(directory,mode){
  const evidence=await read(directory);
  if(mode==='retention'&&!evidence.available)throw new Error('独立迁移通过七天后开放延迟复测。');
  const result=await verify(directory,{mode});
  const id=randomUUID();
  const entry={...result,id,at:new Date().toISOString()};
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
    return JSON.parse(await fs.readFile(target,'utf8'));
   }
  }finally{await fs.rm(pending,{force:true});}
  return entry;
 }
 return {read,run,deliver};
}
