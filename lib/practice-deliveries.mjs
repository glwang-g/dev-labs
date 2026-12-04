import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {collectPracticeDeliveries,selectPracticeDelivery} from './practice-delivery-index.mjs';
import {compareLaunchRevisions,inspectLaunchRevision,launchEvidenceDirectory,launchPortableLayout} from './order-launch-workspace.mjs';
import {createPracticeEvidence} from './practice-evidence.mjs';
import {buildPracticeDeliveryPackage,importPracticeDeliveryPackage} from './practice-delivery-package.mjs';
import {orderApiWorkspace} from './order-api-workspace.mjs';
import {orderFileWorkspace} from './order-file-workspace.mjs';
import {orderTraceWorkspace} from './order-trace-workspace.mjs';
import {orderWriteWorkspace} from './order-write-workspace.mjs';
import {orderLifecycleWorkspace} from './order-lifecycle-workspace.mjs';
import {orderBatchWorkspace} from './order-batch-workspace.mjs';
import {orderReconciliationWorkspace} from './order-reconciliation-workspace.mjs';
import {verifyLaunchLabDraft} from './order-launch-verify.mjs';
import {verifyOrderApiDraft} from './order-api-verify.mjs';
import {verifyOrderFileDraft} from './order-file-verify.mjs';
import {verifyOrderTraceDraft} from './order-trace-verify.mjs';
import {verifyOrderWriteDraft} from './order-write-verify.mjs';
import {verifyOrderLifecycleDraft} from './order-lifecycle-verify.mjs';
import {verifyOrderBatchDraft} from './order-batch-verify.mjs';
import {verifyOrderReconciliationDraft} from './order-reconciliation-verify.mjs';
import {interruptedPractice,practiceRuntimeDiagnostic} from './practice-runtime-diagnostic.mjs';
import {comparePracticeEnvironment} from './practice-environment.mjs';
import {inspectPracticeTrackEnvironment} from './practice-ruleset.mjs';
import {inventoryRustWorkspace} from './inventory-rust-workspace.mjs';
import {verifyInventoryRustDraft} from './inventory-rust-verify.mjs';
import {orderOutboxWorkspace} from './order-outbox-workspace.mjs';
import {verifyOrderOutboxDraft} from './order-outbox-verify.mjs';

const implementations={
 'order-launch':{inspectDeliveredRevision:inspectLaunchRevision,compareDeliveredRevisions:compareLaunchRevisions,
  evidenceDirectory:launchEvidenceDirectory,portableLayout:launchPortableLayout,verify:verifyLaunchLabDraft},
 'order-api':{...orderApiWorkspace,verify:verifyOrderApiDraft},
 'order-file':{...orderFileWorkspace,verify:verifyOrderFileDraft},
 'order-trace':{...orderTraceWorkspace,verify:verifyOrderTraceDraft},
 'order-write':{...orderWriteWorkspace,verify:verifyOrderWriteDraft},
 'order-lifecycle':{...orderLifecycleWorkspace,verify:verifyOrderLifecycleDraft},
 'order-batch':{...orderBatchWorkspace,verify:verifyOrderBatchDraft},
 'order-reconciliation':{...orderReconciliationWorkspace,verify:verifyOrderReconciliationDraft},
 'inventory-rust':{...inventoryRustWorkspace,verify:verifyInventoryRustDraft},
 'order-outbox':{...orderOutboxWorkspace,verify:verifyOrderOutboxDraft}
};

const reviewSchema='devlabs-order-delivery-review-1';
export const isPracticeReviewId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const immutableRevision=delivery=>({commit:delivery.commit,revision:delivery.assessment.revision});

export function practiceWorkspaceLayout(track){
 return Object.hasOwn(implementations,track)?implementations[track].portableLayout:null;
}

export function createPracticeDeliveryService(readTrack){
 const list=filter=>collectPracticeDeliveries(readTrack,filter);
 async function selection(id){
  const [track]=String(id??'').split(':',1);
  if(!Object.hasOwn(implementations,track))throw new Error('请选择已登记的工程交付。');
  const progress=await readTrack(track);
  const {items}=await collectPracticeDeliveries(()=>progress,{track});
  const delivery=selectPracticeDelivery(items,id);
  const receipt=(progress.records??[]).find(entry=>entry.id===delivery.assessment?.id);
  return {delivery,directory:progress.directory,workspace:implementations[track],checks:receipt?.checks??[]};
 }
 async function inspection({delivery,directory,workspace}){
  if(!delivery.assessment)return {status:delivery.status,...(delivery.receiptIssue?{receiptIssue:delivery.receiptIssue}:{})};
  if(!directory)return {status:'repository-missing'};
  try{
   return await workspace.inspectDeliveredRevision(directory,delivery.commit,delivery.assessment.revision);
  }catch{return {status:'unavailable'};}
 }
 async function historyFolder({directory,workspace}){
  return path.join(await workspace.evidenceDirectory(directory),'delivery-reviews');
 }
 async function history(selected){
  const folder=await historyFolder(selected);
  const files=await fs.readdir(folder).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
  const prefix=selected.delivery.commit+'-';
  const reports=await Promise.all(files.filter(name=>name.startsWith(prefix)&&/^[a-f0-9-]+\.json$/.test(name))
   .map(async name=>JSON.parse(await fs.readFile(path.join(folder,name),'utf8'))));
  return reports.sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
 }
 async function recordedReview(deliveryId,reviewId){
  if(!isPracticeReviewId(reviewId))throw new Error('复验标识无效。');
  const [track,commit,...extra]=String(deliveryId??'').split(':');
  if(extra.length||!Object.hasOwn(implementations,track)||!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit??'')){
   throw new Error('请选择已登记的工程交付。');
  }
  const {directory}=await readTrack(track);
  if(!directory)return null;
  const folder=await historyFolder({directory,workspace:implementations[track]});
  const file=path.join(folder,commit+'-'+reviewId+'.json');
  const info=await fs.lstat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(!info)return null;
  if(!info.isFile()||info.size>1024*1024)throw new Error('复验回执文件无效。');
  const record=JSON.parse(await fs.readFile(file,'utf8'));
  if(record?.id!==reviewId||record.deliveryId!==deliveryId||record.commit!==commit||
     record.format!==reviewSchema||!['passed','failed','unavailable'].includes(record.status)||
     !Number.isFinite(Date.parse(record.at))||!Array.isArray(record.checks)){
   throw new Error('复验回执与交付不一致。');
  }
  return record;
 }
 async function preflight(id){
  const {status}=await inspection(await selection(id));
  return {deliveryId:id,status};
 }
 async function detail(id){
  const selected=await selection(id);
  const {source,artifacts,...result}=await inspection(selected);
  const reviews=await history(selected).catch(()=>null);
  return {delivery:selected.delivery,integrity:result,reviews};
 }
 async function compare(id,other){
  const [first,second]=await Promise.all([selection(id),selection(other)]);
  const left=first.delivery;
  const right=second.delivery;
  if(left.track!==right.track)throw new Error('请选择同一练习的两条交付。');
  if(!left.assessment||!right.assessment)return {left,right,comparison:{left:left.status,right:right.status,diff:null}};
  const comparison=await first.workspace.compareDeliveredRevisions(first.directory,immutableRevision(left),immutableRevision(right))
   .catch(()=>({left:'unavailable',right:'unavailable',diff:null}));
  return {left,right,comparison};
 }
 async function reverify(id,{reviewId=randomUUID()}={}){
  const stored=await recordedReview(id,reviewId);
  if(stored)return stored;
  const selected=await selection(id);
  const {delivery,workspace}=selected;
  const integrity=await inspection(selected);
  if(integrity.status!=='verified')throw new Error('交付无法完整核验，请先查看完整性状态。');
  const folder=await historyFolder(selected);
  const environment=await inspectPracticeTrackEnvironment(delivery.track);
  const result=await workspace.verify({lab:delivery.lab,commit:delivery.commit,committed:true,source:integrity.source,
   ...(integrity.artifacts?{artifacts:integrity.artifacts}:{})},
   {mode:'assessment'}).then(result=>{
    const interrupted=interruptedPractice(result);
    const diagnostic=practiceRuntimeDiagnostic(result.diagnostic?.reason);
    return {status:interrupted?'unavailable':result.passed?'passed':'failed',
     checks:interrupted?[]:result.checks.map(({rule,passed})=>({rule,passed})),
     ...(diagnostic?{diagnostic}:{})};
   },
    ()=>({status:'unavailable',checks:[]}));
  const record={id:reviewId,at:new Date().toISOString(),format:reviewSchema,mode:'assessment',
   deliveryId:delivery.id,commit:delivery.commit,revision:delivery.assessment.revision,environment,
   environmentChanges:comparePracticeEnvironment(delivery.assessment.environment,environment),...result};
  await fs.mkdir(folder,{recursive:true});
  const filename=path.join(folder,delivery.commit+'-'+record.id);
  const pending=path.join(folder,randomUUID()+'.pending');
  try{
   await fs.writeFile(pending,JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
   try{await fs.link(pending,filename+'.json');}
   catch(error){
    if(error.code!=='EEXIST')throw error;
    const winner=await recordedReview(id,reviewId);
    if(!winner)throw error;
    return winner;
   }
  }finally{await fs.rm(pending,{force:true});}
  return record;
 }
 async function exportPackage(id){
  const selected=await selection(id);
  const integrity=await inspection(selected);
  return buildPracticeDeliveryPackage({...selected,integrity,layout:selected.workspace.portableLayout});
 }
 return {list,detail,compare,preflight,recordedReview,reverify,exportPackage};
}

export function restorePracticeDeliveryPackage(manifest,options){
 return importPracticeDeliveryPackage(manifest,practiceWorkspaceLayout(manifest?.delivery?.track),options);
}

export function createLocalPracticeDeliveryService(directory){
 return createPracticeDeliveryService(async track=>({directory,...await readLocalPracticeEvidence(track,directory)}));
}

export function readLocalPracticeEvidence(track,directory){
 if(!Object.hasOwn(implementations,track))throw new Error('未知工程练习。');
 const workspace=implementations[track];
 return createPracticeEvidence(workspace,workspace.verify).read(directory);
}
