import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {commitOrderBatch,previewOrderBatch} from '../lib/order-batch-contract.mjs';

const initial=()=>({version:1,orders:['order-1','order-2','order-3'].map(id=>({
 id,current:{status:'pending',version:0},events:[]
}))});
const commands=[{id:'order-2',action:'cancel',expectedVersion:0},{id:'order-1',action:'capture',expectedVersion:0}];

test('batch preview is read only and commit updates all selected orders and events together',()=>{
 const ledger=initial();
 const plan=previewOrderBatch(ledger,commands);
 assert.equal(plan.status,200);
 assert.deepEqual(plan.changes.map(({id,after})=>[id,after.status]),[['order-2','cancelled'],['order-1','paid']]);
 assert.deepEqual(ledger,initial());
 assert.equal(previewOrderBatch(ledger,commands.map(({id,action,expectedVersion})=>({expectedVersion,id,action}))).token,plan.token);
 const applied=commitOrderBatch(ledger,commands,plan.token);
 assert.equal(applied.status,200);
 assert.deepEqual(applied.ledger.orders.map(order=>order.current),
  [{status:'paid',version:1},{status:'cancelled',version:1},{status:'pending',version:0}]);
 assert.deepEqual(applied.ledger.orders[0].events,[plan.changes[1].event]);
 assert.deepEqual(applied.ledger.orders[1].events,[plan.changes[0].event]);
 assert.deepEqual(ledger,initial());
});

test('an invalid command, stale order or changed preview cannot leave a partial update',()=>{
 const ledger=initial();
 const planned=previewOrderBatch(ledger,commands);
 const invalid=[commands[0],{...commands[1],action:'refund'}];
 assert.deepEqual(previewOrderBatch(ledger,invalid),{status:409,error:'ILLEGAL_TRANSITION',index:1,id:'order-1'});
 assert.deepEqual(previewOrderBatch(ledger,[commands[0],commands[0]]),
  {status:400,error:'DUPLICATE_ORDER',index:1,id:'order-2'});
 assert.deepEqual(previewOrderBatch(ledger,[commands[0],{...commands[1],id:'unknown'}]),
  {status:404,error:'ORDER_NOT_FOUND',index:1,id:'unknown'});
 const mismatched=commitOrderBatch(ledger,[...commands].reverse(),planned.token);
 assert.equal(mismatched.error,'PREVIEW_MISMATCH');
 assert.equal(mismatched.ledger,ledger);
 assert.equal(commitOrderBatch(ledger,commands,'bad').error,'INVALID_PREVIEW');
 const alternative=[{...commands[1],action:'cancel'}];
 const {ledger:next}=commitOrderBatch(ledger,alternative,previewOrderBatch(ledger,alternative).token);
 const stale=commitOrderBatch(next,commands,planned.token);
 assert.deepEqual(stale,{status:409,error:'VERSION_CONFLICT',index:1,id:'order-1',ledger:next});
 assert.deepEqual(next.orders[1],ledger.orders[1]);
});

test('batch CLI preserves separate evidence and rejects a solution that commits a successful prefix',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-order-batch-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo');
 const tool=fileURLToPath(new URL('../tools/order-batch.mjs',import.meta.url));
 const cli=async (...args)=>{
  const {stdout}=await promisify(execFile)(process.execPath,[tool,...args],{timeout:20000});
  return JSON.parse(stdout);
 };
 const source=await fs.readFile(new URL('../lib/order-batch-contract.mjs',import.meta.url),'utf8');
 await cli('prepare',root);
 const first=(await cli('lab',root,'preview')).directory;
 await assert.rejects(cli('verify',first),error=>JSON.parse(error.stdout).checks.some(({rule,passed})=>rule==='read-only-preview'&&!passed));
 assert.ok((await cli('practice',first)).exercises.some(item=>item.rule==='read-only-preview'&&item.task));
 await fs.writeFile(path.join(first,'batch.mjs'),source);
 assert.equal((await cli('verify',first)).passed,true);
 await cli('save',first);
 const middle=(await cli('lab',root,'commit')).directory;
 assert.equal(await fs.readFile(path.join(middle,'batch.mjs'),'utf8'),source);
 const writesPrefix=source.replace('if(planned.status!==200)return {...planned,ledger};',`
  if(planned.status!==200&&planned.index>0){
   const prefix=commands.slice(0,planned.index);
   return commitOrderBatch(ledger,prefix,previewOrderBatch(ledger,prefix).token);
  }
  if(planned.status!==200)return {...planned,ledger};`);
 await fs.writeFile(path.join(middle,'batch.mjs'),writesPrefix);
 await assert.rejects(cli('verify',middle),error=>{
  const result=JSON.parse(error.stdout);
  return result.outcome==='failed'&&!result.diagnostic&&result.checks.some(({rule,passed})=>rule==='no-partial-write'&&!passed);
 });
 const final=(await cli('lab',root,'overlap')).directory;
 await fs.writeFile(path.join(final,'batch.mjs'),source);
 const saved=await cli('save',final);
 const qualification=await cli('assess',final);
 assert.equal(qualification.commit,saved.commit);
 assert.equal(qualification.outcome,'passed');
 assert.ok(qualification.checks.some(({rule,passed})=>rule==='disjoint-batches'&&passed));
 const delivery=await cli('deliver',final);
 assert.equal(delivery.assessment,qualification.id);
 await assert.rejects(cli('retest',final),/七天后/);
 const receipt=path.join(root,'.git','devlabs-batch-evidence',qualification.id+'.json');
 await fs.writeFile(receipt,JSON.stringify({...qualification,at:new Date(Date.now()-8*86400000).toISOString()}));
 const retest=await cli('retest',final);
 assert.ok(retest.checks.some(({rule,passed})=>rule==='refund-batch'&&passed));
 assert.ok(retest.checks.some(({rule,passed})=>rule==='restart-audit'&&passed));
 assert.deepEqual(new Set((await cli('evidence',root)).records.map(record=>record.mode)),
  new Set(['training','assessment','retention','delivery']));
});
