import assert from 'node:assert/strict';
import {test} from 'node:test';
import {comparePracticeRuns,practiceRunEntries,practiceRunJournal} from '../lib/practice-run-journal.mjs';

const commit='a'.repeat(40);
const revision='b'.repeat(64);
const secret='/Users/private/ledger';
const id=number=>'11111111-2222-4333-8444-'+String(number).padStart(12,'0');
const key=number=>'order-lifecycle:'+id(number);
function entry(number,overrides={}){
 return {id:id(number),at:new Date(Date.UTC(2026,11,3,8,number)).toISOString(),
  mode:'training',lab:'audit',passed:false,commit,revision,committed:false,
  observations:[secret],checks:[{rule:'audit-rebuild',passed:false,actual:secret}],...overrides};
}

test('engineering run journal exposes safe check summaries and matches exact bound assessment records',async()=>{
 const receipt=entry(2,{mode:'assessment',committed:true,passed:true,checks:[{rule:'refund-race',passed:true,expected:secret}]});
 const delivery={mode:'delivery',id:'delivery-'+commit,at:receipt.at,commit,assessment:receipt.id};
 const read=async track=>track==='order-lifecycle'?[entry(1),receipt,delivery,entry(3,{mode:'retention',passed:undefined,checks:null})]:[];
 const training=await practiceRunJournal(read,new URLSearchParams({record:key(1)}));
 assert.equal(training.entry.committed,false);
 assert.deepEqual(training.entry.checks,[{rule:'audit-rebuild',status:'failed'}]);
 assert.equal(training.remedies[0].rule,'audit-rebuild');
 assert.equal(training.entry.deliveryId,null);
 const assessment=await practiceRunJournal(read,new URLSearchParams({record:key(2)}));
 assert.equal(assessment.entry.deliveryId,'order-lifecycle:'+commit);
 assert.deepEqual(assessment.remedies,[]);
 const report=await practiceRunJournal(read,new URLSearchParams([['export',key(1)],['export',key(2)],['export',key(3)]]));
 assert.equal(report.entries[2].status,'unknown');
 assert.ok(!JSON.stringify(report).includes(secret));
 await assert.rejects(practiceRunJournal(read,new URLSearchParams({record:key(9)})),/找不到/);
});

test('engineering run filters and cursor preserve page boundaries when newer runs arrive',async()=>{
 const records=Array.from({length:15},(_,index)=>entry(index+1));
 const read=async track=>{
  if(track==='order-file')throw new Error('one track unavailable');
  return track==='order-lifecycle'?records:[];
 };
 const params=new URLSearchParams({mode:'training',status:'failed',from:entry(2).at,until:entry(19).at});
 const first=await practiceRunJournal(read,params);
 assert.equal(first.entries.length,12);
 assert.equal(first.total,14);
 assert.deepEqual(first.unavailable,['order-file']);
 records.push(entry(16));
 params.set('cursor',first.nextCursor);
 const second=await practiceRunJournal(read,params);
 assert.deepEqual(second.entries.map(item=>item.id),[key(3),key(2)]);
 assert.equal(second.nextCursor,null);
 params.set('cursor','broken');
 await assert.rejects(practiceRunJournal(read,params),/分页位置/);
});

test('comparison distinguishes improved, regressed, newly checked and absent rules from unchanged checks',()=>{
 const [before,after]=practiceRunEntries('order-lifecycle',[
  entry(1,{checks:[{rule:'audit-rebuild',passed:false},{rule:'service-start',passed:true},
   {rule:'persisted-pair',passed:true},{rule:'corrupt-audit',passed:false}]}),
  entry(2,{checks:[{rule:'audit-rebuild',passed:true},{rule:'service-start',passed:false},
   {rule:'restart-audit',passed:true},{rule:'corrupt-audit',passed:false}]})
 ]);
 assert.deepEqual(comparePracticeRuns(before,after).map(change=>change.change),
  ['improved','regressed','not-checked','unchanged','added']);
 assert.throws(()=>comparePracticeRuns(before,{...after,mode:'retention'}),/同一练习/);
 assert.throws(()=>comparePracticeRuns(before,{...after,lab:'version'}),/同一练习/);
});
