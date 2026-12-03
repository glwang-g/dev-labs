import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createProjectEvidence,projectEvidence} from '../lib/project-evidence.mjs';
import {nextProjectStep,projectJourney} from '../lib/project-journey.mjs';
import {projectDueText} from '../public/project-progress.js';

test('engineering todo lists assessment eligibility, active work and earliest due task',()=>{
  const now=Date.parse('2026-03-08T10:00:00Z');
  const state={inventoryPort:{commit:'abcd',coverageChallenge:{attempts:[]}},clubProject:{step:1}};
  const assessment=phase=>projectJourney(state,now).find(item=>item.phase===phase);
  assert.equal(assessment('transfer').status,'available');
  assert.equal(assessment('delayed').status,'locked');
  state.inventoryPort.coverageChallenge.active={phase:'transfer'};
  assert.equal(nextProjectStep(projectJourney(state,now)).id,'inventory-port-transfer');
  delete state.inventoryPort.coverageChallenge.active;
  state.inventoryPort.coverageChallenge.attempts.push({phase:'transfer',status:'passed',at:'2026-03-02T10:00:00Z'});
  assert.equal(assessment('transfer').status,'completed');
  assert.equal(assessment('delayed').status,'scheduled');
  assert.equal(assessment('delayed').dueAt,'2026-03-09T10:00:00.000Z');
  assert.equal(projectJourney(state,Date.parse(assessment('delayed').dueAt)).find(item=>item.phase==='delayed').status,'available');
  assert.equal(nextProjectStep([{status:'scheduled',dueAt:'2026-03-10T00:00:00Z'},assessment('delayed')]).id,'inventory-port-delayed');
  assert.match(projectDueText(assessment('delayed').dueAt,'scheduled',now),/约 1 天后/);
  assert.match(projectDueText(assessment('delayed').dueAt,'available',Date.parse(assessment('delayed').dueAt)),/已到期/);
});

test('engineering evidence opens exact recorded commits, compares revisions and reports missing objects',async()=>{
  const directory=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-evidence-')));
  const repo=path.join(directory,'inventory-retest');
  const git=(...args)=>execFileSync('git',['-c','user.name=Test Learner','-c','user.email=test@devlabs.local',
    '-c','commit.gpgsign=false',...args],{cwd:repo,encoding:'utf8'}).trim();
  try {
    await fs.mkdir(repo);
    git('init','-q');
    await fs.writeFile(path.join(repo,'store.cjs'),'module.exports = {};\n');
    git('add','--','store.cjs');
    git('commit','-qm','Initial delivery');
    const first=git('rev-parse','HEAD');
    await fs.writeFile(path.join(repo,'store.cjs'),'module.exports = { revised: true };\n');
    git('commit','-qam','Revise');
    const revised=git('rev-parse','HEAD');
    const at='2026-12-01T10:00:00.000Z';
    const state={
      inventoryProject:{commit:'00abcdef0',firstDeliveredAt:'2026-11-24T00:00:00.000Z'},
      inventoryRetest:{commit:first,completedAt:at,draft:{code:'source must not be returned'},
        attempts:[{at,action:'deliver',passed:true,checks:[{label:'原回归',passed:true}]}],
        receipts:[{id:'one',at,commit:first,passed:true,checks:[]}],
        revisions:[{id:'two',parent:first,commit:revised,completedAt:'2026-12-02T10:00:00.000Z',
          attempts:[{at,action:'deliver',passed:true,checks:[{label:'修订回归',passed:true}]}]}]},
      inventoryPort:{commit:'eadface0',sourceCommit:first,attempts:[{at,action:'check',passed:false,
        checks:[{title:'私有检查规则',js:'passed',python:'unavailable'}]}],
        coverageRuns:[{id:'coverage',at,reference:{status:'matched'},
          scenario:{title:'private authored scenario',version:2,steps:[]},
          results:[{title:'重复撤销',status:'detected'},{title:'原子预留',status:'missed'}]}],
        coverageChallenge:{active:{id:'hidden-active',phase:'delayed'},attempts:[
          {id:'assessment-one',phase:'transfer',status:'failed',at,checks:{workflow:true,prediction:false,distinguishes:false}},
          {id:'assessment-two',phase:'transfer',status:'passed',at:'2026-12-02T10:00:00.000Z',
            checks:{workflow:true,prediction:true,distinguishes:true},scenario:{title:'private assessment answer'}}
        ]},
        debugRuns:[{id:'public',kind:'custom',at,revision:'abc',passed:true,
          scenario:{title:'learner entered title',initial:{paper:2},steps:[{method:'GET',path:'/stock'}]},
          js:[{status:200,body:{paper:2}}],python:[{status:200,body:{paper:2}}]}]}
    };
    const command=async (bin,args,options)=>{
      try { return {code:0,output:execFileSync(bin,args,{...options,encoding:'utf8',stdio:['pipe','pipe','pipe']})}; }
      catch(error) { return {code:error.status,output:error.stderr}; }
    };
    const read=createProjectEvidence({directory,command});
    const report=await read(state);
    assert.deepEqual(report.events.filter(event=>event.kind==='revision').map(event=>event.commit),[revised]);
    assert.equal(report.events.find(event=>event.kind==='run').runId,'public');
    assert.doesNotMatch(JSON.stringify(report),/source must not be returned|learner entered title/);
    assert.equal(report.events.find(event=>event.project==='inventory-port'&&event.kind==='check').result,'unavailable');
    const revision=report.events.find(event=>event.kind==='revision');
    assert.equal(projectEvidence(state).events.find(event=>event.kind==='revision').id,revision.id);
    const detail=await read(state,{eventId:revision.id});
    assert.equal(detail.initial.commit,first);
    assert.equal(detail.initial.checks[0].title,'原回归');
    assert.equal(detail.event.checks[0].title,'修订回归');
    assert.match(detail.stats,/store\.cjs/);
    const trace=await read(state,{eventId:report.events.find(event=>event.kind==='run').id});
    assert.equal(trace.trace.python[0].body.paper,2);
    const coverage=report.events.find(event=>event.kind==='coverage');
    assert.equal(coverage.result,'recorded');
    assert.deepEqual([coverage.version,coverage.detected,coverage.evaluated],[2,1,2]);
    assert.equal((await read(state,{eventId:coverage.id})).event.checks[1].result,'missed');
    const assessments=report.events.filter(event=>event.kind==='assessment');
    assert.deepEqual(assessments.map(event=>event.result),['passed','failed']);
    assert.equal((await read(state,{eventId:assessments[1].id})).event.checks[1].result,'failed');
    const progress=await read(state,{progress:true});
    assert.equal(progress.format,'devlabs-engineering-progress-1');
    assert.equal(progress.projects.find(item=>item.phase==='delayed').status,'started');
    assert.equal(progress.events,undefined);
    assert.doesNotMatch(JSON.stringify({report,progress}),/private authored scenario|private assessment answer|hidden-active/);
    const verify=await read(state,{verify:true});
    assert.equal(verify.commits.find(item=>item.commit===first).status,'available');
    assert.equal(verify.commits.find(item=>item.project==='inventory').status,'repository-missing');
    state.inventoryRetest.receipts.push({id:'missing',at,commit:'a'.repeat(40),checks:[],passed:true});
    const broken=await read(state,{verify:true});
    assert.equal(broken.commits.find(item=>item.commit==='a'.repeat(40)).status,'commit-missing');
    const missing=projectEvidence(state).events.find(item=>item.commit==='a'.repeat(40));
    assert.equal((await read(state,{eventId:missing.id})).missing,true);
    await assert.rejects(read(state,{eventId:'forged'}),/找不到/);
  } finally {await fs.rm(directory,{recursive:true,force:true});}
});
