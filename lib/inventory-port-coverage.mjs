import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import model from '../templates/inventory-port/fault-model.cjs';
import {portSamples} from './inventory-port-cases.mjs';
import {firstPortMismatch} from './inventory-port-debug.mjs';
import {portChallengeAttempts} from './inventory-port-challenge.mjs';

const modelVersion='inventory-faults-1';
const sampleByFault={
  'partial-reserve':'atomic','failed-order-lock':'atomic','ordered-signature':'identity','repeat-release':'release'
};

function currentStatus(task,record) {
  const saved=task.cases?.find(item=>item.id===record.scenario.id);
  return saved?.archived?'archived':saved?.version===record.scenario.version?'current':'outdated';
}

export function portCoverageView(task) {
  const records=task.coverageRuns||[];
  return {faults:model.faults,records:records.map(record=>({
    id:record.id,at:record.at,caseId:record.scenario.id,title:record.scenario.title,version:record.scenario.version,
    status:currentStatus(task,record),reference:record.reference.status,
    results:record.results.map(({id,status})=>({id,status}))
  })),practice:(task.coveragePractice||[]).slice(-12)};
}

export async function runPortCoverage(task,scenario,at,execute) {
  const reference=await execute(scenario);
  const index=reference.rows?firstPortMismatch(scenario,reference.rows):-1;
  const baseline=reference.rows&&index===-1?await execute(scenario,null,true):null;
  const status=!reference.rows||baseline&&!baseline.rows?'unavailable':index>=0?'incorrect':
    firstPortMismatch(scenario,baseline.rows)>=0?'conflict':'matched';
  const results=status==='matched'?await Promise.all(Object.entries(model.faults).map(async ([id,title])=>{
    const tested=await execute(scenario,id);
    if (!tested.rows) return {id,title,status:'unavailable'};
    const step=firstPortMismatch(scenario,tested.rows);
    return step===-1?{id,title,status:'missed'}:{id,title,status:'detected',step:step+1,
      reference:reference.rows[step],actual:tested.rows[step]};
  })):[];
  const record={id:randomUUID(),at,modelVersion,sourceCommit:task.sourceCommit,scenario:structuredClone(scenario),
    reference:{status,...(index>=0?{step:index+1,actual:reference.rows[index]}:{})},results};
  (task.coverageRuns||=[]).push(record);
  return record;
}

export async function handlePortCoverage(task,body,at,execute) {
  const records=task.coverageRuns||[];
  if (body.action==='coverage-read') {
    const record=records.find(item=>item.id===body.runId);
    if (!record) throw new Error('找不到这次反例验证。');
    return {coverageRun:record};
  }
  if (body.action==='coverage-export') {
    if (!Array.isArray(body.runIds)||!body.runIds.length||body.runIds.length>30) throw new Error('请选择 1 至 30 条反例验证。');
    const selected=new Set(body.runIds);
    const matching=records.filter(item=>selected.has(item.id));
    if (matching.length!==selected.size) throw new Error('部分记录已不可读取。');
    return {format:'devlabs-inventory-coverage-1',records:matching.map(item=>({...item,status:currentStatus(task,item)})),
      assessments:portChallengeAttempts(task).map(({scenario,...summary})=>summary)};
  }
  const run=records.find(item=>item.id===body.runId);
  if (!run?.results.some(item=>item.id===body.fault&&item.status==='missed')) throw new Error('请从未识别的缺陷打开补练。');
  const scenario=portSamples.find(item=>item.id===sampleByFault[body.fault]);
  const lesson={title:model.faults[body.fault],initial:scenario.initial,
    steps:scenario.steps.map(({expected,...request})=>request)};
  if (body.action==='coverage-lesson') return {lesson};
  if (!Number.isInteger(body.prediction)||body.prediction<1||body.prediction>scenario.steps.length) {
    throw new Error('请先预测最早出现差异的步骤。');
  }
  const [normal,fault]=await Promise.all([execute(scenario,null,true),execute(scenario,body.fault)]);
  if (!normal.rows||!fault.rows) throw new Error('未取得完整补练结果，请重试。');
  const actual=normal.rows.findIndex((response,index)=>!isDeepStrictEqual(response,fault.rows[index]))+1;
  if (!actual) throw new Error('该补练暂未取得可区分的结果。');
  const record={at,runId:run.id,fault:body.fault,prediction:body.prediction,actual,passed:actual===body.prediction};
  (task.coveragePractice||=[]).push(record);
  return {lesson,practice:record};
}
