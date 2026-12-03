import {debugSolution,debugCounterexample} from './debug-fixtures.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {units,makeQuestion} from '../lib/route-catalog.mjs';
const solutions={summarizePaid:`function summarizePaid(orders){const paid=orders.filter(o=>o.status==='paid');const total=paid.reduce((s,o)=>s+o.amount,0);return {total,count:paid.length,average:paid.length?total/paid.length:0};}`,sumPaid:`function sumPaid(orders){return orders.filter(o=>o.status==='paid').reduce((s,o)=>s+o.amount,0);}function groupPaid(orders){const r=Object.create(null);for(const o of orders)if(o.status==='paid')r[o.customer]=(r[o.customer]||0)+o.amount;return r;}function report(orders){return {total:sumPaid(orders),byCustomer:groupPaid(orders)};}`,report:`function report(orders){return orders.filter(o=>o.status==='paid').reduce((s,o)=>s+o.amount,0);}`,group:`function report(orders){const r=Object.create(null);for(const o of orders)if(o.status==='paid')r[o.customer]=(r[o.customer]||0)+o.amount;return r;}`,validTotal:`function validTotal(records){if(!Array.isArray(records))throw new TypeError();return records.filter(o=>o&&o.status==='paid'&&Number.isSafeInteger(o.amount)&&o.amount>=0).reduce((s,o)=>s+o.amount,0);}`,countEligible:`function countEligible(orders,minimum){return orders.filter(o=>o.status==='paid'&&o.amount>=minimum).length;}`,buildReport:`function buildReport(records){if(!Array.isArray(records))throw new TypeError();const byCustomer=Object.create(null);let total=0,rejected=0;for(const o of records){if(!o||typeof o.customer!=='string'||!Number.isSafeInteger(o.amount)||o.amount<0||!['paid','cancelled'].includes(o.status)){rejected++;continue;}if(o.status==='paid'){total+=o.amount;byCustomer[o.customer]=(byCustomer[o.customer]||0)+o.amount;}}return {total,byCustomer,rejected};}`};
test('all S0 prediction variants execute with declared results',()=>{for(const u of units.filter(u=>u.stage==='S0'))for(let i=0;i<u.trainingCount;i++)for(const mode of ['train','exam']){const q=makeQuestion(u.id,i,mode);let output;vm.runInNewContext(q.starter,{console:{log:x=>output=String(x)}},{timeout:100});assert.equal(output,q.expected,u.id);}});
test('entire JavaScript route gates all units and stages, then validates a real project delivery',async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-route-'));process.env.DEVLABS_DATA_DIR=dir;const {initialize,createServer}=await import('../server.mjs');await initialize();const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;async function api(action,extra={}){const r=await fetch(base+'/api/route',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,...extra})});const data=await r.json();if(!r.ok)throw new Error(data.error);return data;}async function regular(route,body){const r=await fetch(base+'/api/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const d=await r.json();assert.equal(r.status,200,JSON.stringify(d));return d;}let r;async function solve(q){if(q.unitId==='debug'){const code=debugSolution(q);if(q.debugTools)await api('debug-test',{questionId:q.id,code,...debugCounterexample(q.debugTools.variant)});return api('answer',{questionId:q.id,code});}if(q.kind==='predict'){let answer;vm.runInNewContext(q.code,{console:{log:x=>answer=String(x)}},{timeout:100});return api('answer',{questionId:q.id,answer});}if(q.kind==='choice'){const raw=JSON.parse(await fs.readFile(path.join(dir,'state.json'),'utf8')).route;const privateQ=raw.exam&&!raw.exam.finished?raw.exam.questions[raw.exam.index]:raw.current;return api('answer',{questionId:q.id,answer:privateQ.expected});}if(q.kind==='project')return api('answer',{questionId:q.id});const fn=q.code.match(/function (\w+)/)[1];return api('answer',{questionId:q.id,code:fn==='report'&&q.brief.includes('对象')?solutions.group:solutions[fn]});}try{r=await api('select',{unitId:'store'});assert.equal(r.route.lab.entry.status,'pending');assert.equal(r.route.units.find(u=>u.id==='store').passed,false);await api('select',{unitId:'values'});await assert.rejects(()=>api('stage-exam',{stage:'S0'}));for(const stage of ['S0','S1','S2']){for(const u of units.filter(u=>u.stage===stage)){await api('select',{unitId:u.id});if(u.id==='store'){await regular('file',{file:'store.cjs',content:`const fs=require('node:fs');function createStore(file){return {load(){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return [];throw e;}},save(rows){fs.writeFileSync(file,JSON.stringify(rows));}};}module.exports={createStore};`});}if(u.id==='http'){await regular('file',{file:'app.cjs',content:`const http=require('node:http');function createApp(store){return http.createServer((req,res)=>{res.setHeader('content-type','application/json');const url=new URL(req.url,'http://localhost');let value;if(req.method!=='GET'){res.statusCode=405;value={error:'method'};}else if(url.pathname==='/health'){value={status:'ok'};}else if(url.pathname==='/orders'){value=store.load().filter(o=>o.status==='paid'&&(!url.searchParams.has('customer')||o.customer===url.searchParams.get('customer')));}else if(url.pathname==='/summary'){value={total:store.load().filter(o=>o.status==='paid').reduce((s,o)=>s+o.amount,0)};}else{res.statusCode=404;value={error:'missing'};}res.end(JSON.stringify(value));});}module.exports={createApp};`});}if(u.id==='delivery'){await regular('file',{file:'README.md',content:'# Delivery\n'+('Use npm start and npm test. Reproduce the HTTP and persistence tests, inspect git diff, and commit. Handle paid, cancelled, missing file, corrupt JSON, method and URL boundaries. '.repeat(3))});await regular('git',{action:'commit',message:'fix: implement persisted order service and tests'});}for(let i=0;i<u.trainingCount;i++){r=await api('practice');r=await solve(r.route.question);}assert.equal(r.route.units.find(x=>x.id===u.id).passed,false);r=await api('unit-exam');await assert.rejects(()=>api('hint'));while(r.route.exam&&!r.route.exam.finished)r=await solve(r.route.question);assert.equal(r.route.units.find(x=>x.id===u.id).passed,true,JSON.stringify(r));}r=await api('stage-exam',{stage});while(!r.route.exam.finished)r=await solve(r.route.question);assert.equal(r.route.stages[stage].passed,true,JSON.stringify(r));}const state=await fetch(base+'/api/state').then(r=>r.json());assert.equal(state.state.route.exam.questions,undefined);assert.equal(state.state.route.units.filter(u=>u.passed).length,13);const report=await fetch(base+'/api/teaching?unitId=delivery').then(r=>r.json());assert.ok(report.attempts.some(a=>a.projectSnapshot?.['app.cjs']&&a.projectEvidence&&a.sourceHash));assert.equal(report.assessments.filter(e=>e.target==='stage').length,1);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true});}});

// A failed independent assessment must invalidate mastery and require new practice.
test('active assessment drafts are scoped by exam and question and stay private',async()=>{
 const {freshRoute,handleRoute,publicRoute}=await import('../lib/route-service.mjs');
 const route=freshRoute();
 const question=makeQuestion('values',0,'exam');
 route.exam={id:'current-exam',target:'unit',unitId:'values',stage:'S0',index:0,answers:[],questions:[question]};
 const state={route};
 const api=(action,body={})=>handleRoute(state,{action,examId:route.exam.id,questionId:question.id,...body});
 for(const [kind,field,value] of [
  ['predict','answer','unsubmitted-prediction'],['function','code','function unsubmitted() {}'],['choice','answer','1']
 ]){
  question.kind=kind;
  question.options=['first','second'];
  route.exam.drafts=[];
  assert.equal((await api('exam-draft-read')).draft,null);
  const saved=await api('exam-draft-save',{[field]:value});
  assert.equal(saved.draft[field],value);
  assert.equal((await api('exam-draft-save',{[field]:value})).draft.revision,saved.draft.revision);
  assert.equal((await api('exam-draft-save',{[field]:kind==='choice'?'0':'other'})).draftConflict,true);
  const reloaded={route:JSON.parse(JSON.stringify(route))};
  assert.equal((await handleRoute(reloaded,{action:'exam-draft-read',examId:route.exam.id,questionId:question.id})).draft[field],value);
  assert.doesNotMatch(JSON.stringify(publicRoute(route)),/unsubmitted|draftConflict/);
 }
 await assert.rejects(api('exam-draft-read',{questionId:'past-question'}),/考核题目已更新/);
 await assert.rejects(api('exam-draft-read',{examId:'past-exam'}),/考核题目已更新/);
 route.exam.paused=true;
 await assert.rejects(api('exam-draft-read'),/考核题目已更新/);
});

test('assessment draft recovery works for unit, stage, delayed and legacy runs without duplicate answers',async()=>{
 const {freshRoute,handleRoute,publicRoute}=await import('../lib/route-service.mjs');
 const {teachingReport}=await import('../lib/teaching-service.mjs');
 for(const options of [{target:'unit'},{target:'stage'},{target:'unit',purpose:'delayed'},{target:'unit',legacyContent:true}]){
  const route=freshRoute();
  const [first,second]=[makeQuestion('values',0,'exam'),makeQuestion('values',1,'exam')];
  route.exam={id:'resume-exam',labId:'js-orders-values-0',unitId:'values',stage:'S0',index:0,answers:[],
   questions:[first,second],...options};
  let state={route};
  let runs=0;
  const evaluate=async()=>{runs++;return {passed:true,checks:[]};};
  const api=(action,body={})=>handleRoute(state,{action,...body},evaluate,async()=>({}));
  const identity={examId:route.exam.id,questionId:first.id};
  const saved=await api('exam-draft-save',{...identity,answer:'private-not-yet-submitted'});
  const changed=await api('exam-draft-save',{...identity,revision:saved.draft.revision,answer:'updated-private-draft'});
  const pausedOld=await api('exam-pause',{...identity,draftRevision:saved.draft.revision});
  assert.equal(pausedOld.draftConflict,true);
  assert.equal((await api('exam-pause',{...identity,draftRevision:changed.draft.revision})).route.exam.draftSaved,true);
  assert.doesNotMatch(JSON.stringify(teachingReport(state,null,publicRoute(state.route))),/updated-private-draft|private-not-yet-submitted/);
  state=JSON.parse(JSON.stringify(state));
  const resumed=await api('exam-resume');
  assert.equal(resumed.route.question.id,first.id);
  assert.equal(resumed.examDraft.answer,'updated-private-draft');
  const payload={...identity,requestId:'assessment-request-1',draftRevision:changed.draft.revision,answer:'updated-private-draft'};
  const declined=await api('answer',{...payload,answer:'old'});
  assert.equal(declined.draftConflict,true);
  assert.equal(runs,0);
  const next=await api('answer',payload);
  assert.equal(next.route.question.id,second.id);
  assert.equal(next.route.exam.draftSaved,false);
  assert.equal(next.answerReceipt.replayed,false);
  state=JSON.parse(JSON.stringify(state));
  assert.equal((await api('resume',{pendingAnswerId:payload.requestId})).answerReceipt.replayed,true);
  assert.equal((await api('answer',payload)).answerReceipt.replayed,true);
  assert.equal(runs,1);
  await assert.rejects(api('answer',{...payload,answer:'different'}),/已用于其他内容/);
  await assert.rejects(api('exam-draft-save',{...identity,answer:'late browser edit'}),/题目已更新/);
 }
});

test('unit retention schedules eligible qualifications and preserves the existing debug retry window',async()=>{
 const {unitRetention}=await import('../lib/route-retention.mjs');
 const start=Date.parse('2026-03-01T10:00:00Z');
 const day=86400000;
 const candidate=(unitId,options={})=>({id:unitId+'-exam',unitId,target:'unit',passed:true,
  finishedAt:new Date(start).toISOString(),...options});
 const route={assessments:[candidate('values',{purpose:'delayed'}),candidate('values'),
  candidate('validation',{verificationRevision:1}),candidate('aggregate',{verificationRevision:2,legacyContent:true}),
  candidate('debug')],retention:{debug:{at:new Date(start+7*day).toISOString(),passed:false}}};
 assert.equal(unitRetention(route,'values',start+7*day-1).available,false);
 assert.equal(unitRetention(route,'values',start+7*day).available,true);
 assert.equal(unitRetention(route,'validation',start+7*day),null);
 assert.equal(unitRetention(route,'aggregate',start+7*day),null);
 assert.equal(unitRetention(route,'debug',start+8*day-1).available,false);
 assert.equal(unitRetention(route,'debug',start+8*day).available,true);
 route.retention.debug.at='unknown';
 assert.equal(unitRetention(route,'debug',start+7*day).available,true);
});

test('failed assessment requires coverage of its failed concepts before reassessment',async()=>{
 const {handleRoute}=await import('../lib/route-service.mjs');const state={};
 const run=async(q,b)=>({passed:b.answer===q.expected,output:q.expected});
 const api=(action,extra={})=>handleRoute(state,{action,...extra},run,async()=>({}));
 for(let i=0;i<4;i++){await api('practice');await api('answer',{questionId:state.route.current.id,answer:state.route.current.expected});}
 await api('unit-exam');await assert.rejects(()=>api('practice'));
 while(!state.route.exam.finished){const q=state.route.exam.questions[state.route.exam.index];await api('answer',{questionId:q.id,answer:'wrong'});}
 assert.equal(state.route.progress.values.passed,false);assert.equal(state.route.progress.values.needs,4);
 await assert.rejects(()=>api('unit-exam'));const direct=await api('select',{unitId:'branch'});assert.equal(direct.route.lab.entry.status,'pending');await api('select',{unitId:'values'});
 await api('practice');await api('answer',{questionId:state.route.current.id,answer:'wrong'});assert.equal(state.route.progress.values.needs,4);
 while(state.route.progress.values.needs){await api('remediation-practice');await api('answer',{questionId:state.route.current.id,answer:state.route.current.expected});}
 await api('unit-exam');while(!state.route.exam.finished){const q=state.route.exam.questions[state.route.exam.index];await api('answer',{questionId:q.id,answer:q.expected});}
 assert.equal(state.route.progress.values.passed,true);assert.equal(state.route.progress.values.needs,0);
 await api('select',{unitId:'branch'});await assert.rejects(()=>api('stage-exam',{stage:'S0'}));
});
