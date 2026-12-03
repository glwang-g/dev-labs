import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const sku=/^[a-z][a-z0-9-]{0,40}$/;
const order=/^[a-zA-Z0-9-]{1,60}$/;
const validStock=value=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.entries(value).length<=12&&Object.entries(value).every(([name,count])=>
    sku.test(name)&&Number.isSafeInteger(count)&&count>=0);

export function normalizePortCase(value) {
  const title=typeof value?.title==='string'?value.title.trim():'';
  if (!title||title.length>80||!validStock(value.initial)||!Array.isArray(value.steps)||
      !value.steps.length||value.steps.length>12) throw new Error('请填写标题、初始库存和 1 至 12 步请求。');
  const steps=value.steps.map((step,index)=>{
    const operation=step?.operation;
    const fail=()=>{throw new Error('第 '+(index+1)+' 步的请求或预测不符合库存接口格式。');};
    if (!['reserve','release','stock'].includes(operation)) fail();
    const request=operation==='stock'?{method:'GET',path:'/stock'}:{
      method:operation==='reserve'?'POST':'DELETE',path:'/reservations/'+step.order
    };
    if (operation!=='stock'&&(typeof step.order!=='string'||!order.test(step.order))) fail();
    if (operation==='reserve') {
      if (!Array.isArray(step.goods)||!step.goods.length||step.goods.length>12||
          !step.goods.every(row=>row&&typeof row.sku==='string'&&sku.test(row.sku)&&
            Number.isSafeInteger(row.quantity)&&row.quantity>0)||
          new Set(step.goods.map(row=>row.sku)).size!==step.goods.length) fail();
      request.body=step.goods.map(({sku,quantity})=>({sku,quantity}));
    }
    if (step.status!==undefined&&(!Number.isInteger(step.status)||step.status<100||step.status>599)) fail();
    if (step.stock!==undefined&&(operation!=='stock'||!validStock(step.stock))) fail();
    return {...request,prediction:{...(step.status===undefined?{}:{status:step.status}),
      ...(step.stock===undefined?{}:{body:{...step.stock}})}};
  });
  if (!steps.some(step=>Object.keys(step.prediction).length)) throw new Error('请至少为一步保存响应或库存预测。');
  return {title,initial:{...value.initial},steps};
}

export function savePortCase(task,body,at) {
  const normalized=normalizePortCase(body.scenario);
  const list=task.cases||[];
  const index=list.findIndex(item=>item.id===body.caseId);
  if (body.caseId&&(index===-1||list[index].version!==body.version||list[index].archived)) {
    throw new Error('反例版本已更新或已归档，请重新读取。');
  }
  const item={...normalized,id:body.caseId||randomUUID(),version:index===-1?1:list[index].version+1,at};
  if (index===-1) (task.cases||=[]).push(item);
  else list[index]=item;
  return item;
}

export function publicPortRuns(task,samples) {
  const recent=task.debugRuns||[];
  const old=task.sample;
  const scenario=samples.find(sample=>sample.id===old?.sampleId);
  return scenario?[{...old,id:'legacy-'+old.sampleId,kind:'sample',scenario,sourceCommit:task.sourceCommit},...recent]:recent;
}

export function locatePythonError(output,directory,files) {
  const frames=[...output.matchAll(/^\s*File "([^"]+)", line (\d+)(?:,.*)?$/gm)];
  const source=frames.findLast(match=>files.some(file=>match[1]===directory+'/'+file));
  if (!source) return null;
  const record=source[1].slice(directory.length+1);
  const line=Number(source[2]);
  return Number.isSafeInteger(line)&&line>0?{file:record,line}:null;
}

export function readPortTrace(result,cases) {
  const rows=cases.map(()=>[]);
  const lines=result.trace?.split('\n')||[];
  const trailing=lines.pop();
  let index=0,invalid=false;
  for (const line of lines) {
    try {
      const {index:scenario,stepIndex,status,body}=JSON.parse(line);
      if (scenario!==index||stepIndex!==rows[index]?.length||!Number.isInteger(status)||
          status<100||status>599||body===undefined) throw new Error('Invalid HTTP trace');
      rows[index].push({status,body});
      if (rows[index].length===cases[index].steps.length) index++;
    } catch {invalid=true;break;}
  }
  const diagnostic=result.code===null?(result.output.includes('执行超时')?'timeout':'interrupted'):
    result.code!==0?'process-error':invalid||trailing||index!==cases.length?'invalid-trace':null;
  return {rows,diagnostic};
}

export function portLogs(result,diagnostic,directory) {
  if (!result) return null;
  // Keep the learner's regular output, and omit stack traces produced by the runners.
  const safe=value=>value.replaceAll(directory,'[练习目录]');
  const stderr=diagnostic==='process-error'?'':(result.stderr||'').split(
    /^(?:Traceback \(most recent call last\):|Exception occurred during processing of request|[-]{20,}$)/m)[0];
  return {stdout:safe(result.stdout||''),stderr:safe(stderr),truncated:result.truncated||false};
}

export function firstPortMismatch(scenario,rows) {
  return scenario.steps.findIndex((step,index)=>{
    const response=rows?.[index];
    return !response||Object.entries(step.prediction||step.expected).some(([key,expected])=>
      !isDeepStrictEqual(response[key],expected));
  });
}
