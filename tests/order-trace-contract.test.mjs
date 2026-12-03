import {test} from 'node:test';
import assert from 'node:assert/strict';
import {finishOrderTrace,startOrderTrace} from '../lib/order-trace-contract.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

test('order tracing records stable identifiers, normalized routes and limited failure fields',()=>{
 const trace=startOrderTrace({clock:()=>10,now:()=>0,identifier:()=>'server-issued'});
 assert.deepEqual(finishOrderTrace(trace,{method:'GET',pathname:'/orders',status:500,
  error:'DATA_JSON',customer:'private name',body:'private body',token:'secret'},()=>14.4),
 {id:'server-issued',at:'1970-01-01T00:00:00.000Z',route:'/orders',method:'GET',status:500,durationMs:4,outcome:'storage'});
 const unknown=finishOrderTrace(trace,{method:'something',pathname:'/customer/private?token=secret',status:404},()=>4);
 assert.equal(unknown.route,'unmatched');
 assert.equal(unknown.durationMs,0);
 assert.equal(unknown.outcome,'client');
 assert.doesNotMatch(JSON.stringify(unknown),/secret|private/);
});

test('diagnostic Labs verify request correlation, readiness, bounded logs and durable assessment evidence',async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-trace-labs-'));
 const root=path.join(temporary,'exercise');
 const tool=fileURLToPath(new URL('../tools/order-trace.mjs',import.meta.url));
 const run=(action,...args)=>spawnSync(process.execPath,[tool,action,...args],{encoding:'utf8',timeout:15000});
 const read=result=>{
  assert.equal(result.status,0,result.stderr||result.stdout);
  return JSON.parse(result.stdout);
 };
 try{
  read(run('prepare',root));
  assert.deepEqual(read(run('labs')).map(item=>item.id),['events','readiness','lookup']);
  const events=read(run('lab',root,'events')).directory;
  assert.equal(run('verify',events).status,1);
  assert.ok(read(run('practice',events)).exercises.some(item=>item.rule==='trace-id'));
  const contract=await fs.readFile(new URL('../lib/order-trace-contract.mjs',import.meta.url),'utf8');
  const policy=await fs.readFile(new URL('../lib/order-trace-solution.mjs',import.meta.url),'utf8');
  const source=contract+'\n'+policy.replace(/^import .*order-trace-contract.*\n/m,'');
  await fs.writeFile(path.join(events,'diagnostics.mjs'),source);
  const {commit}=read(run('save',events));
  assert.equal(read(run('verify',events)).passed,true);
  const readiness=read(run('lab',root,'readiness')).directory;
  assert.ok(read(run('verify',readiness)).checks.some(item=>item.rule==='readiness-recovery'&&item.passed));
  const lookup=read(run('lab',root,'lookup')).directory;
  const independent=read(run('assess',lookup));
  assert.ok(independent.checks.some(item=>item.rule==='restart-journal'&&item.passed));
  assert.equal(independent.commit,commit);
  assert.equal(run('retest',lookup).status,1);
  const evidenceFile=path.join(root,'.git','devlabs-trace-evidence',independent.id+'.json');
  await fs.writeFile(evidenceFile,JSON.stringify({...independent,at:new Date(Date.now()-8*86400000).toISOString()}));
  assert.ok(read(run('retest',lookup)).checks.some(item=>item.rule==='storage-path-error'&&item.passed));
  assert.equal(read(run('deliver',lookup)).assessment,independent.id);
  const bad=source.replace('return [...events,event].slice(-20)','return [...events,event]');
  await fs.writeFile(path.join(lookup,'diagnostics.mjs'),bad);
  read(run('save',lookup));
  const failed=run('assess',lookup);
  assert.equal(failed.status,1);
  assert.equal(JSON.parse(failed.stdout).checks.find(item=>item.rule==='retention-limit').passed,false);
  assert.equal(run('deliver',lookup).status,1);
 }finally{await fs.rm(temporary,{recursive:true,force:true});}
});
