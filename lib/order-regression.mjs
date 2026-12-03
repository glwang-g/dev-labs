import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {compareOrderRegressionResponse,parseOrderRegressionScenario} from './order-regression-scenario.mjs';
import {orderRegressionFaults,orderRegressionFaultSource} from './order-regression-faults.mjs';
import {withOrderWriteRuntime} from './order-write-runtime.mjs';
import {orderWriteWorkspace} from './order-write-workspace.mjs';

const referenceFile=new URL('./order-write-contract.mjs',import.meta.url);
const digest=value=>createHash('sha256').update(value).digest('hex');
const modelVersion='order-write-faults-1';

async function exercise(source,scenario,reference){
 return withOrderWriteRuntime(source,async({start,query})=>{
  if(!await start())return {status:'unavailable',step:0};
  for(const [index,step] of scenario.steps.entries()){
   const number=index+1;
   try{
    if(step.action==='restart'){
     if(!await start())return {status:'unavailable',step:number};
     continue;
    }
    const result=step.action==='submit'?await query(step.key,step.body):await query();
    const replayed=result.replayed==='true'?true:result.replayed==='false'?false:undefined;
    const mismatches=compareOrderRegressionResponse(step.expect,{...result,replayed});
    if(mismatches.length)return {status:'mismatch',step:number,mismatches};
   }catch{return {status:'unavailable',step:number};}
  }
  return {status:'matched'};
 },{reference});
}

async function evidenceLocation(directory){
 return path.join(await orderWriteWorkspace.evidenceDirectory(directory),'self-regression');
}

export async function readOrderRegression(directory){
 const location=await evidenceLocation(directory);
 const files=await fs.readdir(location).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
 const records=await Promise.all(files.filter(name=>/^[a-f0-9-]{36}\.json$/.test(name))
  .map(async name=>JSON.parse(await fs.readFile(path.join(location,name),'utf8'))));
 return records.sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
}

export async function summarizeOrderRegression(directory){
 const records=await readOrderRegression(directory);
 const latest=records.at(-1);
 if(!latest)return {count:0};
 return {count:records.length,last:{
  at:latest.at,title:latest.scenario.title,lab:latest.lab,
  commit:latest.commit,committed:latest.committed,scenarioHash:latest.scenarioHash,
  reference:latest.reference.status,learner:latest.learner?.status??null,
  detected:latest.faults.filter(fault=>fault.status==='detected').length,total:Object.keys(orderRegressionFaults).length
 }};
}

export async function runOrderRegression(directory,input){
 const scenario=parseOrderRegressionScenario(input);
 const draft=await orderWriteWorkspace.inspectDraft(directory);
 const referenceSource=await fs.readFile(referenceFile,'utf8');
 const reference=await exercise(referenceSource,scenario);
 let learner=null;
 let faults=[];
 if(reference.status==='matched'){
  const [submitted,...variations]=await Promise.all([
   exercise(draft.source,scenario),
   ...Object.keys(orderRegressionFaults).map(async id=>{
    const {status,...result}=await exercise(orderRegressionFaultSource(id),scenario,referenceSource);
    return {id,status:{mismatch:'detected',matched:'missed',unavailable:'unavailable'}[status],...result};
   })
  ]);
  learner=submitted;
  faults=variations;
 }
 const record={
  id:randomUUID(),at:new Date().toISOString(),modelVersion,lab:draft.lab,
  commit:draft.commit,committed:draft.committed,revision:digest(draft.source),
  scenarioHash:digest(JSON.stringify(scenario)),scenario,reference,learner,faults,
  passed:reference.status==='matched'&&learner?.status==='matched'
 };
 const location=await evidenceLocation(directory);
 await fs.mkdir(location,{recursive:true});
 const temporary=path.join(location,record.id+'.pending');
 try{
  await fs.writeFile(temporary,JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
  await fs.rename(temporary,path.join(location,record.id+'.json'));
 }finally{await fs.rm(temporary,{force:true});}
 return record;
}

export async function orderRegressionPractice(directory,id){
 const run=(await readOrderRegression(directory)).find(entry=>entry.id===id);
 if(!run)throw new Error('找不到这次自建回归测试。');
 return {id,exercises:run.faults.filter(fault=>fault.status==='missed').map(({id})=>({id,...orderRegressionFaults[id]}))};
}
