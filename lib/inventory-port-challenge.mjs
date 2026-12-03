import {randomUUID} from 'node:crypto';
import {normalizePortCase,firstPortMismatch} from './inventory-port-debug.mjs';

const delay=7*24*60*60*1000;
const challenges={
  transfer:{
    title:'独立迁移 · 两笔订单并行撤销',
    brief:'使用编号 first 和 second 建立两笔订单。设计反例，证明重复撤销 first 只还一次库存，second 仍占用库存。最后撤销 second，验证库存全部归还。为两次库存查询填写预测。',
    initial:{ribbon:9},
    fault:'repeat-release',
    sequence:[
      ['POST','/reservations/first'],['POST','/reservations/second'],
      ['DELETE','/reservations/first'],['DELETE','/reservations/first'],['GET','/stock',true],
      ['DELETE','/reservations/second'],['GET','/stock',true]
    ]
  },
  delayed:{
    title:'延迟复测 · 释放资源后重试整单',
    brief:'占用订单 held 先消耗某种库存，导致包含两种商品的候补订单 waiting 失败。撤销 held 后，用原编号和原商品重试 waiting。为失败后的库存、重试的状态及重试后的库存填写预测。',
    initial:{card:7,clip:5},
    fault:'failed-order-lock',
    sequence:[
      ['POST','/reservations/held'],['POST','/reservations/waiting'],['GET','/stock',true],
      ['DELETE','/reservations/held'],['POST','/reservations/waiting',true],['GET','/stock',true]
    ]
  }
};

const phases=['transfer','delayed'];
export const portChallengeAttempts=task=>task.coverageChallenge?.attempts||[];

export function portChallengeProgress(task,clock) {
  const attempts=portChallengeAttempts(task);
  const passed=attempts.find(item=>item.phase==='transfer'&&item.status==='passed'&&Number.isFinite(Date.parse(item.at)));
  const due=passed?Date.parse(passed.at)+delay:null;
  const active=task.coverageChallenge?.active;
  const state=Object.fromEntries(phases.map(phase=>[phase,active?.phase===phase?'started':attempts.some(item=>item.phase===phase&&item.status==='passed')
    ?'passed':phase==='transfer'?(task.commit?'available':'locked'):due===null?'locked':clock<due?'waiting':'available']));
  return {state,due:Number.isFinite(due)?new Date(due).toISOString():null};
}

export function portChallengeView(task,clock) {
  const active=task.coverageChallenge?.active;
  if (!active) return {...portChallengeProgress(task,clock),
    attempts:portChallengeAttempts(task).map(({scenario,...summary})=>summary)};
  const {title,brief,initial}=challenges[active.phase];
  return {active:{...active,title,brief,initial}};
}

function matchesWorkflow(scenario,baseline,phase,required) {
  let cursor=0;
  const matched=[];
  for (const [index,step] of scenario.steps.entries()) {
    const milestone=required[cursor];
    if (!milestone) {
      if (step.method==='GET') continue;
      return false;
    }
    const [method,path,predicted]=milestone;
    if (step.method!==method||step.path!==path) {
      if (step.method==='GET') continue;
      return false;
    }
    if (predicted&&!Object.hasOwn(step.prediction,method==='GET'?'body':'status')) continue;
    matched.push(index);
    cursor++;
  }
  if (cursor!==required.length) return false;
  const [first,second,third,fourth,fifth,sixth,seventh]=matched;
  if (phase==='transfer') {
    return [first,second].every(i=>baseline[i].status===201)&&[third,fourth,sixth].every(i=>baseline[i].status===200)&&
      baseline[fifth].body.ribbon<scenario.initial.ribbon&&baseline[seventh].body.ribbon===scenario.initial.ribbon;
  }
  const original=scenario.steps[second].body;
  const retried=scenario.steps[fifth].body;
  return baseline[first].status===201&&baseline[second].status===409&&baseline[fourth].status===200&&
    baseline[fifth].status===201&&original.length===2&&retried.length===2&&original.every(item=>
      retried.some(other=>other.sku===item.sku&&other.quantity===item.quantity));
}

export async function handlePortChallenge(task,body,now,execute) {
  const saved=task.coverageChallenge||={attempts:[]};
  const at=new Date(now).toISOString();
  if (body.action==='challenge-start') {
    if (saved.active?.phase===body.phase&&saved.active) return;
    if (saved.active||!phases.includes(body.phase)||portChallengeView(task,now).state[body.phase]!=='available') {
      throw new Error('这个独立任务当前不可开始。');
    }
    saved.active={id:randomUUID(),phase:body.phase,startedAt:at};
    return;
  }
  const active=saved.active;
  if (saved.attempts.some(item=>item.id===body.id)) return;
  if (!active||active.id!==body.id) throw new Error('找不到这次独立任务。');
  const summary={...active,at};
  if (body.action==='challenge-end') {
    saved.attempts.push({...summary,status:'ended'});
    delete saved.active;
    return;
  }
  const challenge=challenges[active.phase];
  const scenario=normalizePortCase({title:challenge.title,initial:challenge.initial,steps:body.steps});
  const [baseline,fault]=await Promise.all([execute(scenario,null,true),execute(scenario,challenge.fault)]);
  if (!baseline.rows||!fault.rows) throw new Error('运行中断，已保留本次任务，请重试。');
  const checks={
    workflow:matchesWorkflow(scenario,baseline.rows,active.phase,challenge.sequence),
    prediction:firstPortMismatch(scenario,baseline.rows)===-1,
    distinguishes:firstPortMismatch(scenario,fault.rows)>=0
  };
  saved.attempts.push({...summary,status:Object.values(checks).every(Boolean)?'passed':'failed',checks,scenario});
  delete saved.active;
}
