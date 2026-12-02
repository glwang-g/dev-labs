import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createProjectEvidence,projectEvidence} from '../lib/project-evidence.mjs';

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
