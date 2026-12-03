import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {changeOrderStatus,newOrderLifecycle,rebuildOrderLifecycle} from '../lib/order-lifecycle-contract.mjs';

test('order changes advance only through allowed states and yield one replayable event per change',()=>{
 const pending=newOrderLifecycle();
 const payment=changeOrderStatus(pending,{action:'capture',expectedVersion:0});
 const refunded=changeOrderStatus(payment.current,{action:'refund',expectedVersion:1});
 assert.deepEqual(payment,{status:200,current:{status:'paid',version:1},
  event:{action:'capture',from:'pending',to:'paid',version:1}});
 assert.deepEqual(refunded,{status:200,current:{status:'refunded',version:2},
  event:{action:'refund',from:'paid',to:'refunded',version:2}});
 assert.deepEqual(pending,{status:'pending',version:0});
 assert.deepEqual(rebuildOrderLifecycle([payment.event,refunded.event]),refunded.current);
 const cancel=changeOrderStatus(pending,{action:'cancel',expectedVersion:0});
 assert.deepEqual(rebuildOrderLifecycle([cancel.event]),{status:'cancelled',version:1});
});

test('stale versions, terminal states and invalid audit data cannot create a transition',()=>{
 const pending=newOrderLifecycle();
 const {current,event}=changeOrderStatus(pending,{action:'capture',expectedVersion:0});
 assert.deepEqual(changeOrderStatus(current,{action:'cancel',expectedVersion:0}),
  {status:409,error:'VERSION_CONFLICT',current});
 assert.deepEqual(changeOrderStatus(current,{action:'cancel',expectedVersion:1}),
  {status:409,error:'ILLEGAL_TRANSITION',current});
 assert.deepEqual(changeOrderStatus(pending,{action:'refund',expectedVersion:0}),
  {status:409,error:'ILLEGAL_TRANSITION',current:pending});
 for(const command of [null,{action:'__proto__',expectedVersion:0},{action:['capture'],expectedVersion:0},{action:'capture',expectedVersion:-1},
  {action:'capture',expectedVersion:0.25},{action:'capture',expectedVersion:'0'}]){
  assert.deepEqual(changeOrderStatus(pending,command),{status:400,error:'INVALID_COMMAND'});
 }
 const cancelled=changeOrderStatus(pending,{action:'cancel',expectedVersion:0});
 assert.equal(changeOrderStatus(cancelled.current,{action:'capture',expectedVersion:1}).error,'ILLEGAL_TRANSITION');
 assert.throws(()=>rebuildOrderLifecycle([event,event]),/无效或乱序/);
 assert.throws(()=>rebuildOrderLifecycle([{...event,to:'refunded'}]),/无效或乱序/);
 assert.throws(()=>rebuildOrderLifecycle([null]),/无效或乱序/);
});

test('order lifecycle labs enforce version conflicts and audit integrity over real HTTP and retain separate evidence',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-order-lifecycle-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo');
 const tool=fileURLToPath(new URL('../tools/order-lifecycle.mjs',import.meta.url));
 const cli=async (...args)=>{
  const {stdout}=await promisify(execFile)(process.execPath,[tool,...args],{timeout:20000});
  return JSON.parse(stdout);
 };
 const source=await fs.readFile(new URL('../lib/order-lifecycle-contract.mjs',import.meta.url),'utf8');
 await cli('prepare',root);
 const first=(await cli('lab',root,'transition')).directory;
 await assert.rejects(cli('verify',first),error=>JSON.parse(error.stdout).checks.some(({rule,passed})=>rule==='allowed-moves'&&!passed));
 assert.ok((await cli('practice',first)).exercises.some(item=>item.rule==='allowed-moves'&&item.task));
 await fs.writeFile(path.join(first,'lifecycle.mjs'),source);
 assert.equal((await cli('verify',first)).passed,true);
 await cli('save',first);
 const version=(await cli('lab',root,'version')).directory;
 assert.equal(await fs.readFile(path.join(version,'lifecycle.mjs'),'utf8'),source);
 const noVersion=source.replace('if(command.expectedVersion!==current.version){','if(false){');
 await fs.writeFile(path.join(version,'lifecycle.mjs'),noVersion);
 await assert.rejects(cli('verify',version),error=>JSON.parse(error.stdout).checks.some(({rule,passed})=>rule==='stale-version'&&!passed));
 await fs.writeFile(path.join(version,'lifecycle.mjs'),source);
 assert.equal((await cli('verify',version)).passed,true);
 const final=(await cli('lab',root,'audit')).directory;
 const code=path.join(final,'lifecycle.mjs');
 const loose=source.split('export function rebuildOrderLifecycle')[0]+
  "export function rebuildOrderLifecycle(events){return {status:events.at(-1)?.to??'pending',version:events.length};}";
 await fs.writeFile(code,loose);
 await assert.rejects(cli('verify',final),error=>JSON.parse(error.stdout).checks.some(({rule,passed})=>rule==='corrupt-audit'&&!passed));
 await fs.writeFile(code,source);
 const saved=await cli('save',final);
 const qualification=await cli('assess',final);
 assert.equal(qualification.commit,saved.commit);
 assert.ok(qualification.checks.some(({rule,passed})=>rule==='refund-race'&&passed));
 const delivery=await cli('deliver',final);
 assert.equal(delivery.assessment,qualification.id);
 await assert.rejects(cli('retest',final),/七天后/);
 const receipt=path.join(root,'.git','devlabs-lifecycle-evidence',qualification.id+'.json');
 await fs.writeFile(receipt,JSON.stringify({...qualification,at:new Date(Date.now()-8*86400000).toISOString()}));
 const retest=await cli('retest',final);
 assert.ok(retest.checks.some(({rule,passed})=>rule==='retention-audit'&&passed));
 assert.deepEqual(new Set((await cli('evidence',root)).records.map(record=>record.mode)),
  new Set(['training','assessment','retention','delivery']));
});
