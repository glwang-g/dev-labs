import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {withLocalHttpExercise} from '../lib/local-http-exercise.mjs';
import {practiceRuntimeDiagnostic,practiceRuntimeOutcome} from '../lib/practice-runtime-diagnostic.mjs';
import {practiceJourney} from '../lib/practice-journey.mjs';
import {comparePracticeRuns,practiceRunEntries} from '../lib/practice-run-journal.mjs';
import {practiceCapabilityEvidence} from '../lib/practice-capability-evidence.mjs';

test('engineering runtime evidence separates interrupted runs from wrong assertions and retains only public reason codes',()=>{
 assert.deepEqual(practiceRuntimeOutcome([{passed:false}],{reason:'http-timeout',detail:'private request body'}),{
  passed:false,outcome:'interrupted',diagnostic:{reason:'http-timeout',phase:'request',outcome:'interrupted',retryable:true}
 });
 assert.equal(practiceRuntimeOutcome([{passed:false}],{reason:'submission-syntax'}).outcome,'failed');
 assert.deepEqual(practiceRuntimeOutcome([{passed:false}]),{passed:false,outcome:'failed'});
 assert.deepEqual(practiceRuntimeOutcome([{passed:true}]),{passed:true,outcome:'passed'});
 assert.equal(practiceRuntimeDiagnostic('toString'),null);
});

test('the HTTP runner reports real syntax, malformed response and timed-out request conditions',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-diagnostic-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 await fs.writeFile(path.join(directory,'start.mjs'),`
  import {createServer} from 'node:http';
  import {respond} from './exercise.mjs';
  const server=createServer(respond);
  server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port})));
 `);
 const run=(source,exercise)=>withLocalHttpExercise({starter:directory,files:['start.mjs'],
  sourceFile:'exercise.mjs',source},exercise);
 await Promise.all([
  run('export const respond =',async({start,diagnostic})=>{
   assert.equal(await start(),false);
   assert.equal(diagnostic().reason,'submission-syntax');
  }),
  run("export const respond=(request,response)=>response.end('secret-sample-data');",async({start,query,diagnostic})=>{
   assert.equal(await start(),true);
   await assert.rejects(query('/orders'),SyntaxError);
   assert.deepEqual(diagnostic(),practiceRuntimeDiagnostic('http-invalid-json'));
  }),
  run('export const respond=()=>{};',async({start,query,diagnostic})=>{
   assert.equal(await start(),true);
   await assert.rejects(query('/orders'),{name:'TimeoutError'});
   assert.deepEqual(diagnostic(),practiceRuntimeDiagnostic('http-timeout'));
  })
 ]);
});

test('interrupted verification suggests a retry and preserves earned assessment, retention and capability evidence',()=>{
 const receipt=number=>'11111111-2222-4333-8444-'+String(number).padStart(12,'0');
 const draft={mode:'training',lab:'transition',id:receipt(1),at:'2026-12-03T08:01:00Z',passed:true,
  checks:[{rule:'stale-version',passed:true}]};
 const interruption={...draft,id:receipt(2),at:'2026-12-03T08:02:00Z',passed:false,outcome:'interrupted',
  diagnostic:{reason:'http-timeout',body:'/Users/private/testfile'},checks:[{rule:'stale-version',passed:false}]};
 const resume=practiceJourney('order-lifecycle',{status:'started',directory:'/tmp/lifecycle',records:[draft,interruption]});
 assert.equal(resume.next.id,'verify');
 assert.match(resume.next.command,/ verify .*\.devlabs-labs\/transition/);
 assert.equal(resume.labs[0].everPassed,true);
 const [committed,pending]=practiceRunEntries('order-lifecycle',[draft,interruption]);
 assert.equal(pending.status,'interrupted');
 assert.deepEqual(pending.checks,[]);
 assert.equal(JSON.stringify(pending).includes('/Users/private'),false);
 assert.throws(()=>comparePracticeRuns(committed,pending),/完整结果/);
 const evidence=practiceCapabilityEvidence([committed,pending]).find(item=>item.id==='write-consistency');
 assert.equal(evidence.phases.training.failed,0);
 assert.equal(evidence.phases.training.interrupted,1);
 const qualification={mode:'assessment',lab:'audit',id:receipt(3),at:'2026-12-03T08:03:00Z',passed:true,commit:'a'.repeat(40)};
 const delivery={mode:'delivery',commit:qualification.commit,assessment:qualification.id};
 const retention={...qualification,mode:'retention',id:receipt(4),at:'2026-12-11T08:00:00Z'};
 const incompleteAssessment={...interruption,mode:'assessment',lab:'audit'};
 const incompleteRetest={...interruption,mode:'retention',lab:'audit'};
 assert.deepEqual(practiceJourney('order-lifecycle',{status:'started',records:[incompleteAssessment]}).next,
  {id:'assess',lab:'audit',retry:true});
 assert.deepEqual(practiceJourney('order-lifecycle',{status:'completed',available:true,
  records:[qualification,delivery,incompleteRetest]}).next,{id:'retest',lab:'audit',retry:true});
 const earned=practiceJourney('order-lifecycle',{status:'completed',available:true,records:[qualification,delivery,retention,
  incompleteAssessment,incompleteRetest]});
 assert.equal(earned.assessment.status,'passed');
 assert.equal(earned.retention.status,'passed');
 assert.equal(earned.next.id,'complete');
});
