import assert from 'node:assert/strict';
import {test} from 'node:test';
import {collectPracticeJourney,practiceCatalog,practiceJourney} from '../lib/practice-journey.mjs';

test('engineering practice catalog uses the established curriculum and summarizes locked tracks with no credit',()=>{
 assert.deepEqual(Object.keys(practiceCatalog),['order-launch','order-api','order-file','order-trace','order-write','order-lifecycle','order-batch','order-reconciliation','inventory-rust','order-outbox']);
 const progress=practiceJourney('order-write',{status:'locked'});
 assert.deepEqual(progress.labs.map(({id})=>id),['submit','replay','concurrent']);
 assert.ok(progress.labs.every(lab=>lab.status==='unstarted'&&!lab.everPassed));
 assert.equal(progress.assessment.status,'unstarted');
 assert.throws(()=>practiceJourney('constructor',{status:'locked'}),/未知工程练习/);
});

test('engineering practice keeps historical training credit and requires a matching assessment for a delivery',()=>{
 const progress=practiceJourney('order-trace',{status:'completed',records:[
  {mode:'training',lab:'events',passed:true},
  {mode:'training',lab:'events',passed:false},
  {mode:'training',lab:'legacy',passed:true},
  {mode:'assessment',lab:'lookup',passed:true,id:'qualification',commit:'verified'},
  {mode:'assessment',lab:'lookup',passed:false,id:'newAttempt',commit:'different'},
  {mode:'delivery',commit:'different',assessment:'qualification'},
  {mode:'delivery',commit:'verified',assessment:'qualification'},
  {mode:'retention',lab:'lookup',passed:false}
 ],dueAt:'2026-12-10T00:00:00Z',available:true});
 assert.deepEqual(progress.labs.map(({status,everPassed})=>[status,everPassed]),
  [['failed',true],['unstarted',false],['unstarted',false]]);
 assert.deepEqual(progress.assessment,{status:'passed',commit:'verified'});
 assert.deepEqual(progress.delivery,{status:'recorded',commit:'verified'});
 assert.deepEqual(progress.retention,{status:'failed',dueAt:'2026-12-10T00:00:00Z',available:true});
 const unmatched=practiceJourney('order-trace',{status:'completed',records:[
  {mode:'assessment',lab:'lookup',passed:true,id:'qualification',commit:'verified'},
  {mode:'delivery',commit:'different',assessment:'qualification'}
 ]});
 assert.equal(unmatched.delivery.status,'unstarted');
});

test('engineering practice resumes the first unfinished Lab and quotes legitimate CLI paths',()=>{
 const directory="/tmp/Lin's work";
 const records=[{mode:'training',lab:'submit',passed:true}];
 const next=practiceJourney('order-write',{status:'started',directory,records}).next;
 assert.deepEqual(next,{id:'lab',lab:'replay',command:"node tools/order-write.mjs lab '/tmp/Lin'\\''s work' replay"});
 records.push({mode:'training',lab:'replay',passed:false});
 const failed=practiceJourney('order-write',{status:'started',directory,records}).next;
 assert.deepEqual(failed,{id:'practice',lab:'replay',
  command:"node tools/order-write.mjs practice '/tmp/Lin'\\''s work/.devlabs-labs/replay'"});
 records.push({mode:'training',lab:'replay',passed:true},{mode:'training',lab:'concurrent',passed:true});
 assert.equal(practiceJourney('order-write',{status:'started',directory,records}).next.id,'assess');
});

test('qualified work must be delivered at the recorded revision before showing retest status',()=>{
 const directory='/tmp/order-write';
 const records=[{mode:'assessment',lab:'concurrent',id:'qualification',commit:'verified',passed:true}];
 const options={status:'started',directory,records,dueAt:'2026-12-10T00:00:00Z'};
 assert.equal(practiceJourney('order-write',options).next.id,'deliver');
 records.push({mode:'delivery',commit:'verified',assessment:'qualification'});
 assert.deepEqual(practiceJourney('order-write',options).next,{id:'scheduled',dueAt:options.dueAt});
 assert.equal(practiceJourney('order-write',{...options,available:true}).next.id,'retest');
 records.push({mode:'retention',lab:'concurrent',passed:true});
 assert.equal(practiceJourney('order-write',{...options,available:true}).next.id,'complete');
});

test('engineering practice overview prioritizes actionable evidence and isolates unreadable tracks',async()=>{
 const items=await collectPracticeJourney(async track=>{
  if(track==='order-launch')throw new Error('unreadable record');
  if(track==='order-write')return {status:'started',records:[{mode:'training',lab:'submit',passed:false}]};
  if(track==='order-trace')return {status:'locked'};
  return {status:'available'};
 });
 assert.deepEqual(items.map(item=>item.next.id),['practice','prepare','prepare','prepare','prepare','prepare','prepare','prepare','error','locked']);
 assert.deepEqual(items[8],{track:'order-launch',title:'订单服务启动配置',status:'error',next:{id:'error'}});
});
