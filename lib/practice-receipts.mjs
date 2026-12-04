import fs from 'node:fs/promises';
import path from 'node:path';

const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const oid='(?:[a-f0-9]{40}|[a-f0-9]{64})';
const receiptName=new RegExp('^(?:'+uuid+'|delivery-'+oid+')\\.json$');
const assessmentId=new RegExp('^'+uuid+'$');
const commitId=new RegExp('^'+oid+'$');
const modes=new Set(['training','assessment','retention']);
const receiptLimit=1024*1024;
const concurrency=24;

function validReceipt(value,id){
 if(!value||value.id!==id||typeof value.at!=='string'||!Number.isFinite(Date.parse(value.at)))return false;
 if(id.startsWith('delivery-')){
  return value.mode==='delivery'&&value.commit===id.slice('delivery-'.length)&&
   typeof value.assessment==='string'&&assessmentId.test(value.assessment);
 }
 if(value.mode==='assessment'&&value.passed===true){
  return typeof value.commit==='string'&&commitId.test(value.commit)&&value.committed!==false&&
   (value.revision===undefined||typeof value.revision==='string'&&/^[a-f0-9]{64}$/.test(value.revision));
 }
 return modes.has(value.mode)&&(value.passed===undefined||typeof value.passed==='boolean');
}

export async function readPracticeReceipt(directory,name){
 if(typeof name!=='string'||!receiptName.test(name))throw new Error('工程验收回执文件名无效。');
 const id=name.slice(0,-5);
 const file=path.join(directory,name);
 let input;
 try{
  const info=await fs.lstat(file);
  if(!info.isFile())return {issue:{id,status:'not-regular'}};
  if(info.size>receiptLimit)return {issue:{id,status:'too-large'}};
  input=await fs.readFile(file,'utf8');
 }catch{return {issue:{id,status:'unreadable'}};}
 let record;
 try{record=JSON.parse(input);}catch{return {issue:{id,status:'invalid-json'}};}
 return validReceipt(record,id)?{record}:{issue:{id,status:'invalid-receipt'}};
}

export async function readPracticeReceipts(directory){
 const names=(await fs.readdir(directory).catch(error=>{
  if(error.code==='ENOENT')return [];
  throw error;
 })).filter(name=>receiptName.test(name)).sort();
 const records=[],issues=[];
 for(let offset=0;offset<names.length;offset+=concurrency){
  const results=await Promise.all(names.slice(offset,offset+concurrency).map(name=>readPracticeReceipt(directory,name)));
  for(const item of results){
   if(item.record)records.push(item.record);
   else issues.push(item.issue);
  }
 }
 records.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id));
 return {records,issues};
}
