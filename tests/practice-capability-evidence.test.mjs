import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
 orderApiPractice,orderBatchPractice,orderFilePractice,orderLaunchPractice,orderLifecyclePractice,
 inventoryRustPractice,orderOutboxPractice,orderReconciliationPractice,orderTracePractice,orderWritePractice
} from '../lib/curriculum.mjs';
import {collectPracticeCapabilityEvidence,practiceCapabilities,practiceCapabilityEvidence} from '../lib/practice-capability-evidence.mjs';

test('engineering capabilities refer to real named checks across all practices',()=>{
 const documented={
  'order-launch':orderLaunchPractice,'order-api':orderApiPractice,'order-file':orderFilePractice,
  'order-trace':orderTracePractice,'order-write':orderWritePractice,'order-lifecycle':orderLifecyclePractice,
  'order-batch':orderBatchPractice,'order-reconciliation':orderReconciliationPractice,'inventory-rust':inventoryRustPractice,
  'order-outbox':orderOutboxPractice
 };
 assert.equal(practiceCapabilities.length,6);
 assert.deepEqual(new Set(practiceCapabilities.flatMap(item=>Object.keys(item.rules))),new Set(Object.keys(documented)));
 for(const {rules} of practiceCapabilities){
  for(const [track,ids] of Object.entries(rules)){
   for(const id of ids)assert.ok(Object.hasOwn(documented[track],id),track+':'+id);
  }
 }
});

test('engineering evidence keeps latest check observations separate by phase and isolates unrelated checks',()=>{
 const commit='a'.repeat(40);
 const row=(id,track,mode,rule,status,runStatus,committed=false)=>({
  id,track,mode,status:runStatus,at:`2026-12-03T08:00:0${id}.000Z`,
  commit,committed,checks:[{rule,status}]
 });
 const records=[
  row('1','order-write','training','same-key-replay','passed','passed'),
  row('2','order-write','training','same-key-replay','failed','failed'),
  row('3','order-lifecycle','assessment','parallel-version','passed','failed',true),
  row('4','order-write','retention','restart-replay','passed','passed',true),
  row('5','order-api','retention','parallel-version','failed','failed'),
  row('6','order-write','delivery','same-key-replay','passed','passed',true)
 ];
 const matrix=practiceCapabilityEvidence(records);
 const {phases}=matrix.find(item=>item.id==='write-consistency');
 assert.deepEqual([phases.training.observed,phases.training.passed,phases.training.failed],[1,0,1]);
 assert.equal(phases.training.evidence[0].runId,'2');
 assert.equal(phases.training.evidence[0].previousPassingRunId,'1');
 assert.equal(phases.training.evidence[0].commit,null);
 assert.equal(phases.assessment.evidence[0].runStatus,'failed');
 assert.equal(phases.assessment.evidence[0].commit,commit);
 assert.equal(phases.retention.passed,1);
 assert.equal(matrix.find(item=>item.id==='audit-integrity').phases.assessment.observed,0);
});

test('capability collection preserves incomplete history and does not apply a newer revision retest to older evidence',async()=>{
 const good='a'.repeat(40),next='b'.repeat(40);
 const rev='c'.repeat(64),nextRev='d'.repeat(64);
 const id=number=>'11111111-2222-4333-8444-'+String(number).padStart(12,'0');
 const record=(number,mode,commit,revision,checks)=>({
  id:id(number),mode,lab:'audit',at:new Date(Date.UTC(2026,11,number)).toISOString(),
  commit,revision,committed:true,passed:true,checks,observations:[{body:'/Users/private/ledger'}]
 });
 const audit=[{rule:'audit-rebuild',passed:true}];
 const records=[
  record(1,'assessment',good,rev,audit),
  record(2,'retention',next,nextRev,audit),
  record(3,'training',good,rev,null)
 ];
 const read=async track=>{
  if(track==='order-trace')throw new Error('inaccessible');
  return track==='order-lifecycle'?{records,dueAt:'2026-12-08T00:00:00.000Z',available:true}:{};
 };
 let result=await collectPracticeCapabilityEvidence(read);
 let evidence=result.capabilities.find(item=>item.id==='audit-integrity');
 assert.deepEqual(evidence.unreadableTracks,['order-trace']);
 assert.equal(evidence.phases.training.observed,0);
 assert.equal(evidence.phases.training.missingDetail,1);
 assert.equal(evidence.retention[0].status,'available');
 assert.equal(evidence.retention[0].retentionId,null);
 assert.equal(evidence.retention[0].assessmentId,'order-lifecycle:'+id(1));
 records.push(record(4,'retention',good,rev,[{rule:'service-start',passed:true}]));
 result=await collectPracticeCapabilityEvidence(read);
 evidence=result.capabilities.find(item=>item.id==='audit-integrity');
 assert.equal(evidence.retention[0].status,'unobserved');
 records.push(record(5,'retention',good,rev,audit));
 result=await collectPracticeCapabilityEvidence(read);
 evidence=result.capabilities.find(item=>item.id==='audit-integrity');
 assert.equal(evidence.retention[0].status,'observed');
 assert.equal(evidence.retention[0].retentionId,'order-lifecycle:'+id(5));
 assert.ok(!JSON.stringify(result).includes('/Users/private'));
});
