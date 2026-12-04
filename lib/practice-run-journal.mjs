import {
 inventoryRustPractice,orderApiPractice,orderBatchPractice,orderFilePractice,orderLaunchPractice,orderLifecyclePractice,orderOutboxPractice,
 orderReconciliationPractice,orderTracePractice,orderWritePractice
} from './curriculum.mjs';
import {indexPracticeDeliveries} from './practice-delivery-index.mjs';
import {practiceCatalog} from './practice-journey.mjs';
import {interruptedPractice,practiceRuntimeDiagnostic} from './practice-runtime-diagnostic.mjs';
import {comparePracticeEnvironment,publicPracticeEnvironment} from './practice-environment.mjs';

const practices={
 'order-launch':orderLaunchPractice,'order-api':orderApiPractice,'order-file':orderFilePractice,
 'order-trace':orderTracePractice,'order-write':orderWritePractice,'order-lifecycle':orderLifecyclePractice,
 'order-batch':orderBatchPractice,'order-reconciliation':orderReconciliationPractice,'inventory-rust':inventoryRustPractice,
 'order-outbox':orderOutboxPractice
};
const modes=new Set(['training','assessment','retention']);
const states=new Set(['passed','failed','interrupted','unknown']);
const receiptId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const commitId=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const ruleId=/^[a-z0-9][a-z0-9-]{0,80}$/;
const timestamp=value=>typeof value==='string'?Date.parse(value):NaN;
const chronological=(a,b)=>timestamp(b.at)-timestamp(a.at)||a.id.localeCompare(b.id);
const pageSize=12;

function publicChecks(values){
 const result=new Map();
 for(const check of Array.isArray(values)?values:[]){
  if(typeof check?.rule==='string'&&ruleId.test(check.rule)&&typeof check.passed==='boolean'){
   result.set(check.rule,{rule:check.rule,status:check.passed?'passed':'failed'});
  }
 }
 return [...result.values()];
}

export function practiceRunEntries(track,records){
 const definition=Object.hasOwn(practiceCatalog,track)?practiceCatalog[track]:null;
 if(!definition)throw new Error('未知工程练习。');
 const deliveries=indexPracticeDeliveries(track,records.filter(Boolean));
 const byReceipt=new Map(deliveries.filter(item=>item.status==='bound').map(item=>[item.assessment.id,item.id]));
 const labs=new Map(definition.labs.map(({id,title})=>[id,title]));
 return records.filter(entry=>modes.has(entry?.mode)&&typeof entry.id==='string'&&receiptId.test(entry.id)&&
  Number.isFinite(timestamp(entry.at))).map(entry=>{
  const interrupted=interruptedPractice(entry);
  const checks=publicChecks(entry.checks).filter(item=>!interrupted||item.status==='passed');
  const diagnostic=practiceRuntimeDiagnostic(entry.diagnostic?.reason);
  const environment=publicPracticeEnvironment(entry.environment);
  const commit=typeof entry.commit==='string'&&commitId.test(entry.commit)?entry.commit:null;
  const baselineCommit=typeof entry.baselineCommit==='string'&&commitId.test(entry.baselineCommit)?entry.baselineCommit:null;
  const toolchain=track==='inventory-rust'&&entry.toolchain&&['rustc','cargo'].every(key=>
   entry.toolchain[key]===null||typeof entry.toolchain[key]==='string'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(entry.toolchain[key]))?
   {rustc:entry.toolchain.rustc,cargo:entry.toolchain.cargo}:null;
  return {
   id:track+':'+entry.id,track,title:definition.title,mode:entry.mode,at:entry.at,
   lab:labs.has(entry.lab)?entry.lab:null,labTitle:labs.get(entry.lab)??null,
   status:interrupted?'interrupted':typeof entry.passed==='boolean'?(entry.passed?'passed':'failed'):'unknown',
   commit,committed:Boolean(commit&&entry.committed===true),
   revision:typeof entry.revision==='string'&&/^[a-f0-9]{64}$/.test(entry.revision)?entry.revision:null,
   deliveryId:byReceipt.get(entry.id)??null,checks,...(diagnostic?{diagnostic}:{}),...(environment?{environment}:{}),
   ...(baselineCommit?{baselineCommit}:{}),...(toolchain?{toolchain}:{})
  };
 });
}

export function comparePracticeRuns(before,after){
 if(before.id===after.id||before.track!==after.track||before.mode!==after.mode||!before.lab||before.lab!==after.lab){
  throw new Error('请选择同一练习、Lab 和验收类型的两条不同记录。');
 }
 if(before.status==='interrupted'||after.status==='interrupted')throw new Error('请选择两条已获得完整结果的运行。');
 const prior=new Map(before.checks.map(({rule,status})=>[rule,status]));
 const later=new Map(after.checks.map(({rule,status})=>[rule,status]));
 return [...new Set([...prior.keys(),...later.keys()])].map(rule=>{
  const previous=prior.get(rule)??null;
  const current=later.get(rule)??null;
  const change=previous===null?'added':current===null?'not-checked':previous===current?'unchanged':
   current==='passed'?'improved':'regressed';
  return {rule,before:previous,after:current,change};
 });
}

function continuation(cursor){
 if(!cursor)return null;
 try{
  if(cursor.length>400||!/^[a-zA-Z0-9_-]+$/.test(cursor))throw new Error();
  const [at,id]=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));
  if(!Number.isFinite(timestamp(at))||typeof id!=='string'||id.length>120||!id)throw new Error();
  return {at,id};
 }catch{throw new Error('分页位置已失效，请重新查询。');}
}

function remedies(entry){
 if(entry.mode!=='training'||entry.status==='interrupted')return [];
 const tasks=practices[entry.track];
 return entry.checks.filter(({rule,status})=>status==='failed'&&Object.hasOwn(tasks,rule)).map(({rule})=>{
  const remedy=tasks[rule];
  return typeof remedy==='string'?{rule,task:remedy}:{rule,task:remedy.task,success:remedy.success};
 });
}

export async function practiceRunJournal(read,query=new URLSearchParams()){
 const track=query.get('track');
 const lab=query.get('lab');
 const mode=query.get('mode');
 const status=query.get('status');
 const from=query.has('from')?timestamp(query.get('from')):Number.NEGATIVE_INFINITY;
 const until=query.has('until')?timestamp(query.get('until')):Number.POSITIVE_INFINITY;
 if((track&&!Object.hasOwn(practiceCatalog,track))||(mode&&!modes.has(mode))||
    (status&&!states.has(status))||!(from<until))throw new Error('筛选条件无效，请检查练习、类型、结果和日期。');
 const tracks=track?[track]:Object.keys(practiceCatalog);
 if(lab&&!tracks.some(id=>practiceCatalog[id].labs.some(item=>item.id===lab)))throw new Error('未知 Lab。');
 const results=await Promise.allSettled(tracks.map(async id=>{
  const data=await read(id);
  const records=Array.isArray(data)?data:data.records??[];
  return {entries:practiceRunEntries(id,records),issues:(data.issues??[]).map(issue=>({track:id,...issue}))};
 }));
 const readable=results.filter(result=>result.status==='fulfilled').map(result=>result.value);
 const entries=readable.flatMap(result=>result.entries);
 const issues=readable.flatMap(result=>result.issues);
 const unavailable=tracks.filter((id,index)=>results[index].status==='rejected');
 const selected=id=>{
  const entry=entries.find(item=>item.id===id);
  if(!entry)throw new Error('找不到这条已结束的工程验收记录。');
  return entry;
 };
 if(query.has('record')){
  const entry=selected(query.get('record'));
  return {entry,remedies:remedies(entry)};
 }
 if(query.has('compare')){
  const ids=query.getAll('compare');
  if(ids.length!==2)throw new Error('请选择两条不同的记录。');
  const [before,after]=ids.map(selected);
  return {before,after,changes:comparePracticeRuns(before,after),
   environmentChanges:comparePracticeEnvironment(before.environment,after.environment)};
 }
 if(query.has('export')){
  const ids=[...new Set(query.getAll('export'))];
  if(ids.length>24)throw new Error('每次最多导出 24 条记录。');
  return {format:'devlabs-engineering-runs-1',entries:ids.map(selected)};
 }
 if(query.get('integrity')==='1')return {format:'devlabs-engineering-receipt-integrity-1',issues,unavailable};
 const key=continuation(query.get('cursor'));
 const filtered=entries.filter(entry=>(!lab||entry.lab===lab)&&(!mode||entry.mode===mode)&&
  (!status||entry.status===status)&&timestamp(entry.at)>=from&&timestamp(entry.at)<until).sort(chronological);
 const remaining=key?filtered.filter(entry=>chronological(entry,key)>0):filtered;
 const page=remaining.slice(0,pageSize),last=page.at(-1);
 const nextCursor=remaining.length>pageSize?Buffer.from(JSON.stringify([last.at,last.id])).toString('base64url'):null;
 return {entries:page.map(({checks,...entry})=>({...entry,total:checks.length,passed:checks.filter(item=>item.status==='passed').length})),
  total:filtered.length,nextCursor,unavailable,...(issues.length?{issues}:{}),
  tracks:Object.entries(practiceCatalog).map(([id,{title,labs}])=>({id,title,labs:labs.map(({id,title})=>({id,title}))}))};
}
