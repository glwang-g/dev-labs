import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeJournal} from '../lib/route-journal.mjs';
import {publicTeaching} from '../lib/teaching-service.mjs';

test('journal summarizes completed evidence and excludes in-progress and legacy private fields',()=>{
 const state={route:{
  exam:{id:'active',finished:false},
  assessments:[{id:'active'},{id:'completed'}],
  attempts:[
   {id:'active-attempt',examId:'active',unitId:'values',mode:'assessment',answer:'private-active'},
   {id:'training',at:'2026-03-01T10:00:00Z',mode:'training',unitId:'values',status:'passed',code:'private-source'},
   {id:'retention',at:'2026-03-02T10:00:00Z',examId:'completed',mode:'assessment',assessmentPurpose:'delayed',
    unitId:'debug',question:{concept:'边界'},status:'unassessed',reviewOutcome:'confirmed',
    checks:[{passed:true,input:'private-input'},{passed:false}]},
   {id:'old',at:'unknown',unitId:'retired'}
  ]
 }};
 const journal=routeJournal(state);
 const teaching=publicTeaching({...state,teaching:{evaluations:[{examId:'active'},{examId:'completed'}]}});
 assert.deepEqual(teaching,{observations:[],assignments:[],evaluations:[{examId:'completed'}]});
 assert.deepEqual(journal.entries.map(item=>item.id),['retention','training','old']);
 assert.deepEqual(journal.entries[0],{id:'retention',at:'2026-03-02T10:00:00Z',category:'retention',
  concept:'边界',unitId:'debug',stage:'S1',status:'review-passed',originalStatus:'unassessed',reviewOutcome:'confirmed',
  checks:{total:2,passed:1}});
 assert.equal(journal.entries[2].at,null);
 assert.equal(journal.entries[2].unitId,null);
 assert.equal(journal.entries[2].status,'unknown');
 assert.doesNotMatch(JSON.stringify(journal),/private-/);
 const read=query=>routeJournal(state,new URLSearchParams(query));
 assert.throws(()=>read({record:'active-attempt'}),/找不到/);
 assert.equal(read({record:'training'}).record.code,'private-source');
 assert.equal(read({record:'retention'}).record.checks[0].input,'private-input');
 assert.equal(read([['compare','retention'],['compare','training']]).records[1].entry.id,'training');
 assert.throws(()=>read([['compare','training'],['compare','training']]),/有效/);
 const summary=read([['export','training'],['export','retention']]);
 assert.equal(summary.entries[1].reviewOutcome,'confirmed');
 assert.equal(summary.entries[1].originalStatus,'unassessed');
 assert.doesNotMatch(JSON.stringify(summary),/private-|2026-|边界|"id"/);
 assert.throws(()=>read({export:'active-attempt'}),/找不到/);
});

test('journal filters date bounds and continues a page after newer attempts are inserted',()=>{
 const attempts=Array.from({length:16},(_,i)=>({id:'attempt-'+String(i).padStart(2,'0'),unitId:'values',mode:'training',
  status:'passed',at:'2026-03-01T10:00:00Z'}));
 const state={route:{attempts}};
 const read=query=>routeJournal(state,new URLSearchParams(query));
 const filters={unit:'values',category:'training',status:'passed',from:'2026-03-01T10:00:00Z',until:'2026-03-02T00:00:00Z'};
 const first=read(filters);
 assert.equal(first.total,16);
 assert.equal(first.entries.length,12);
 attempts.push({...attempts[0],id:'inserted',at:'2026-03-01T15:00:00Z'});
 const next=read({...filters,cursor:first.nextCursor});
 assert.equal(next.total,17);
 assert.deepEqual(next.entries.map(item=>item.id),attempts.slice(12,16).map(item=>item.id));
 assert.equal(next.nextCursor,null);
 assert.equal(read({...filters,until:'2026-03-01T10:00:01Z'}).total,16);
 assert.equal(read({unit:'debug'}).total,0);
 assert.throws(()=>read({from:'2026-03-02',until:'2026-03-01'}),/筛选条件无效/);
 assert.throws(()=>read({cursor:'x'}),/分页位置/);
});
