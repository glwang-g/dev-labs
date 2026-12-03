import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {freshRoute,handleRoute,publicRoute} from '../lib/route-service.mjs';
import {retentionQuestions} from '../lib/route-retention-questions.mjs';
import {teachingReport} from '../lib/teaching-service.mjs';

const runner=fileURLToPath(new URL('../lib/code-runner.mjs',import.meta.url));
const qualification=(unitId,finishedAt)=>({id:unitId+'-baseline',unitId,target:'unit',status:'passed',passed:true,
 verificationRevision:unitId==='values'?1:2,finishedAt,attemptIds:[]});
const applications={
 batchTotals:'function batchTotals(batches){const rows=batches.flat().filter(x=>x.payment.status==="closed");return {total:rows.reduce((n,x)=>n+x.payment.cents,0),count:rows.length};}',
 groupBatches:'function groupBatches(batches){const groups=new Map();for(const x of batches.flat())if(x.payment.status==="closed")groups.set(x.team,(groups.get(x.team)||0)+x.payment.cents);return Object.fromEntries(groups);}',
 buildBatchReport:'function closedRows(batches){return batches.flat().filter(x=>x.payment.status==="closed");} function countTeams(rows){const counts=new Map();for(const x of rows)counts.set(x.team,(counts.get(x.team)||0)+1);return Object.fromEntries(counts);} function buildBatchReport(batches){const rows=closedRows(batches);return {rows,byTeam:countTeams(rows)};}',
 settledCount:'function settledCount(rows){if(!Array.isArray(rows))throw new TypeError();return rows.filter(r=>r&&typeof r.channel==="string"&&r.state==="cleared"&&Number.isSafeInteger(r.money?.cents)&&r.money.cents>=0).length;}',
 invalidChannels:'function invalidChannels(rows){if(!Array.isArray(rows))throw new TypeError();return rows.flatMap((r,i)=>r&&typeof r.channel==="string"&&["cleared","held"].includes(r.state)&&Number.isSafeInteger(r.money?.cents)&&r.money.cents>=0?[]:[i]);}'
};
const wrong={
 batchTotals:'function batchTotals(batches){const rows=batches.flat();return {total:rows.reduce((n,x)=>n+x.payment.cents,0),count:rows.length};}',
 groupBatches:'function groupBatches(batches){const groups={};for(const x of batches.flat())if(x.payment.status==="closed")groups[x.team]=x.payment.cents;return groups;}',
 buildBatchReport:'function closedRows(batches){return batches.flat().filter(x=>x.payment.status==="closed");} function countTeams(rows){const counts=new Map();for(const x of rows)counts.set(x.team,(counts.get(x.team)||0)+1);return Object.fromEntries(counts);} function buildBatchReport(batches){const rows=batches.flat().filter(x=>x.payment.status==="closed");return {rows,byTeam:countTeams(rows)};}',
 settledCount:'function settledCount(rows){if(!Array.isArray(rows))throw new TypeError();return rows.filter(r=>r&&typeof r.channel==="string"&&r.state==="cleared"&&Number.isInteger(r.money?.cents)&&r.money.cents>=0).length;}',
 invalidChannels:'function invalidChannels(rows){if(!Array.isArray(rows))throw new TypeError();return rows.flatMap((r,i)=>r&&typeof r.channel==="string"&&r.state==="cleared"&&Number.isSafeInteger(r.money?.cents)&&r.money.cents>=0?[]:[i]);}'
};
function execute(q,body){
 const result=spawnSync(process.execPath,[runner],{input:JSON.stringify({code:q.kind==='predict'?q.starter:body.code,
  fn:q.fn,cases:q.cases||[]}),encoding:'utf8',timeout:4000});
 assert.equal(result.status,0,result.stderr||result.stdout);
 const actual=JSON.parse(result.stdout.trim().split('\n').at(-1));
 if(q.kind==='predict')return {passed:actual.output===body.answer&&actual.output===q.expected,checks:[]};
 const checks=actual.results.map(item=>({...item,passed:item.error==null&&isDeepStrictEqual(item.actual,item.expected)}));
 return {passed:checks.every(item=>item.passed),checks};
}

test('new retention structures accept correct solutions and reject common wrong implementations',()=>{
 for(const unitId of ['values','aggregate','validation']){
  const questions=retentionQuestions(unitId);
  assert.deepEqual(new Set(questions.flatMap(q=>q.skillKeys)),new Set([0,1,2,3].map(index=>unitId+':'+index)));
  for(const q of questions){
   assert.equal(execute(q,{answer:q.expected,code:applications[q.fn]}).passed,true,q.fn||q.starter);
   assert.equal(execute(q,{answer:'incorrect',code:wrong[q.fn]}).passed,false,q.fn||q.starter);
  }
 }
});

test('retention exam freezes questions and records only the matched practice outside qualification',async()=>{
 const old=new Date(Date.now()-8*86400000).toISOString();
 let state={route:freshRoute()};
 const api=(action,body={})=>handleRoute(state,{action,...body},execute,async()=>({}));
 const route=state.route;
 route.assessments=[qualification('values',old),qualification('aggregate',old),qualification('validation',new Date().toISOString())];
 route.progress={values:{trained:[0,1,2,3],passed:true,needs:0},aggregate:{trained:[0,1,2,3],passed:true,needs:0}};
 await api('practice');
 const original=structuredClone(route.current);
 const qualifications=structuredClone(route.progress);
 await assert.rejects(api('retention-exam',{unitId:'validation'}),/尚未开放/);
 const started=await api('retention-exam',{unitId:'values'});
 assert.equal(started.route.exam.purpose,'delayed');
 const q=route.exam.questions[0];
 assert.equal(started.route.question.knowledge,undefined);
 assert.equal(started.route.question.expected,undefined);
 await assert.rejects(api('hint'),/不开放/);
 await assert.rejects(api('retention-practice-open',{skill:'values:0'}),/不开放/);
 await api('exam-pause');
 state=JSON.parse(JSON.stringify(state));
 assert.equal((await api('exam-resume')).route.question.id,q.id);
 assert.equal(state.route.exam.questions[0].starter,q.starter);
 for(const [index,question] of state.route.exam.questions.entries()){
  await api('answer',{questionId:question.id,answer:index===0?'incorrect':question.expected});
 }
 assert.deepEqual(state.route.progress,qualifications);
 assert.deepEqual(state.route.current,original);
 const ended=publicRoute(state.route);
 assert.deepEqual(ended.retentionHistory.map(item=>item.status),['failed']);
 assert.deepEqual(ended.units.find(unit=>unit.id==='values').retention.targets.map(item=>item.key),['values:0']);
 await assert.rejects(api('retention-practice-open',{skill:'values:2'}),/尚未完成/);
 const practice=await api('retention-practice-open',{skill:'values:0'});
 assert.notEqual(practice.route.retentionPractice.question.id,q.id);
 const practiceQuestion=state.route.retentionPractice.values.current.question;
 await api('retention-practice-check',{questionId:practiceQuestion.id,answer:practiceQuestion.expected});
 await assert.rejects(api('retention-practice-check',{questionId:practiceQuestion.id,answer:practiceQuestion.expected}),/当前复测/);
 assert.deepEqual(state.route.progress,qualifications);
 assert.equal(state.route.retentionPractice.values.attempts.length,1);
 const report=teachingReport(state,'values',publicRoute(state.route));
 assert.equal(report.assessments.filter(item=>item.purpose==='delayed').length,1);
 assert.equal(report.attempts.find(item=>item.mode==='retention-practice').retentionFor,state.route.exam.id);
});
