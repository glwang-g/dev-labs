import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createPracticeDeliveryService,isPracticeReviewId,readLocalPracticeEvidence} from './practice-deliveries.mjs';
import {createPracticeReviewBatch,nextPracticeBatchItem,practiceReviewBatchFormat,
 savePracticeBatchResult,summarizePracticeReviewBatch} from './practice-review-batch.mjs';

function validatePlan(plan,id){
 if(plan?.format!==practiceReviewBatchFormat||plan.id!==id||!Number.isFinite(Date.parse(plan.createdAt))||
    !Array.isArray(plan.items)||plan.items.some(item=>!isPracticeReviewId(item?.reviewId)||item.result!==null)||
    new Set([id,...plan.items.map(item=>item.reviewId)]).size!==plan.items.length+1){
  throw new Error('批次检查点格式无效。');
 }
 const ids=[id,...plan.items.map(item=>item.reviewId)];
 const expected=createPracticeReviewBatch(plan.items.map(item=>item.deliveryId),{
  clock:()=>Date.parse(plan.createdAt),identifier:()=>ids.shift()
 });
 if(plan.items.some((item,index)=>item.track!==expected.items[index].track||item.commit!==expected.items[index].commit)){
  throw new Error('批次交付与检查点不一致。');
 }
 return expected;
}

export function createPracticeReviewBatchStore(directory,deliveries){
 const folder=path.join(directory,'practice-review-batches');
 async function read(id){
  if(!isPracticeReviewId(id))throw new Error('批次标识无效。');
  const file=path.join(folder,id+'.json');
  const info=await fs.lstat(file);
  if(!info.isFile()||info.size>32*1024)throw new Error('批次检查点文件无效。');
  return validatePlan(JSON.parse(await fs.readFile(file,'utf8')),id);
 }
 function report(batch){
  return {...summarizePracticeReviewBatch(batch),format:batch.format,items:batch.items};
 }
 async function inspect(id){
  let batch=await read(id);
  for(const item of batch.items){
   const review=await deliveries.recordedReview(item.deliveryId,item.reviewId);
   if(!review)break;
   batch=savePracticeBatchResult(batch,review);
  }
  return batch;
 }
 async function create(deliveryIds){
  const batch=createPracticeReviewBatch(deliveryIds);
  const checks=await Promise.all(batch.items.map(async item=>deliveries.preflight(item.deliveryId)
   .catch(()=>({deliveryId:item.deliveryId,status:'unavailable'}))));
  const blocked=checks.filter(check=>check.status!=='verified');
  if(blocked.length)throw new Error('交付预检未通过：'+blocked.map(item=>item.deliveryId+' '+item.status).join('、'));
  await fs.mkdir(folder,{recursive:true,mode:0o700});
  const partial=path.join(folder,randomUUID()+'.pending');
  try{
   await fs.writeFile(partial,JSON.stringify(batch)+'\n',{flag:'wx',mode:0o600});
   await fs.link(partial,path.join(folder,batch.id+'.json'));
  }finally{await fs.rm(partial,{force:true});}
  return report(batch);
 }
 async function list(){
  const names=await fs.readdir(folder).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
  const plans=await Promise.all(names.filter(name=>name.endsWith('.json')&&isPracticeReviewId(name.slice(0,-5)))
   .map(name=>read(name.slice(0,-5))));
  return plans.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id))
   .map(({id,createdAt,items})=>({id,createdAt,size:items.length}));
 }
 async function run(id,{one=false}={}){
  let batch=await inspect(id);
  let item;
  while((item=nextPracticeBatchItem(batch))){
   const review=await deliveries.reverify(item.deliveryId,{reviewId:item.reviewId});
   batch=savePracticeBatchResult(batch,review);
   if(one)break;
  }
  return report(batch);
 }
 return {create,list,show:async id=>report(await inspect(id)),run};
}

export async function openPracticeReviewBatchStore(directory){
 const root=await fs.realpath(directory);
 if(!(await fs.stat(root)).isDirectory())throw new Error('请选择学员数据目录。');
 const deliveries=createPracticeDeliveryService(async track=>{
  const target=path.join(root,track);
  const info=await fs.lstat(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(!info?.isDirectory())return {};
  return {directory:target,...await readLocalPracticeEvidence(track,target)};
 });
 return createPracticeReviewBatchStore(root,deliveries);
}
