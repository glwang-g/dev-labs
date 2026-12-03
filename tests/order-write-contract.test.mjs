import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {applyOrderSubmission,createOrderSubmit,emptyOrderLedger} from '../lib/order-write-contract.mjs';
import {verifyOrderWrite} from '../lib/order-write-verify.mjs';
import {orderWriteWorkspace} from '../lib/order-write-workspace.mjs';
import {orderWriteEvidence} from '../lib/order-write-evidence.mjs';
import {readLedger,saveLedger} from '../templates/order-write/ledger.mjs';

test('a submitted order and its receipt enter the ledger together and replay the original response',()=>{
 const empty=emptyOrderLedger();
 const accepted=applyOrderSubmission(empty,'__proto__',{customer:' Lin ',amount:Number.MAX_SAFE_INTEGER});
 assert.equal(accepted.status,201);
 assert.equal(accepted.replayed,false);
 assert.deepEqual(empty,emptyOrderLedger());
 const another=applyOrderSubmission(accepted.ledger,'payment-2',{customer:'Jia',amount:0});
 const restored=JSON.parse(JSON.stringify(another.ledger));
 const replay=applyOrderSubmission(restored,'__proto__',{amount:Number.MAX_SAFE_INTEGER,customer:'Lin'});
 assert.equal(replay.status,201);
 assert.equal(replay.replayed,true);
 assert.deepEqual(replay.body,accepted.body);
 assert.equal(replay.ledger,restored);
 assert.equal(restored.orders.length,2);
 assert.equal(restored.receipts.length,2);
});

test('invalid submissions and conflicts leave existing orders and receipts untouched',()=>{
 const order={customer:'Lin',amount:1};
 const {ledger}=applyOrderSubmission(emptyOrderLedger(),'original',order);
 for(const [key,body,code] of [
  ['',order,'INVALID_KEY'],['two keys',order,'INVALID_KEY'],['a'.repeat(81),order,'INVALID_KEY'],
  ['missing',null,'INVALID_ORDER'],['missing',{customer:'  ',amount:0},'INVALID_ORDER'],
  ['missing',{...order,id:42},'INVALID_ORDER'],['missing',{...order,amount:-1},'INVALID_ORDER'],
  ['missing',{...order,amount:1.5},'INVALID_ORDER'],['missing',{...order,amount:Number.MAX_SAFE_INTEGER+1},'INVALID_ORDER'],
  ['original',{...order,amount:2},'KEY_CONFLICT'],['original',{...order,customer:'Jia'},'KEY_CONFLICT']
 ]){
  const result=applyOrderSubmission(ledger,key,body);
  assert.equal(result.status,code==='KEY_CONFLICT'?409:400);
  assert.deepEqual(result.body,{error:code});
  assert.equal(result.ledger,ledger);
 }
 assert.equal(ledger.orders.length,1);
 assert.equal(ledger.receipts.length,1);
});

test('the ledger saves orders and receipts in one file and preserves readable state on rejection',async t=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'devlabs-order-write-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const file=path.join(directory,'orders.json');
 const empty=await readLedger(file);
 assert.deepEqual(empty,emptyOrderLedger());
 const {ledger}=applyOrderSubmission(empty,'starter',{customer:'Lin',amount:3});
 await saveLedger(file,ledger);
 assert.deepEqual(await readLedger(file),ledger);
 await assert.rejects(saveLedger(file,{...ledger,receipts:[]}),/invalid orders or receipts/);
 assert.deepEqual(await readLedger(file),ledger);
 assert.deepEqual(await readdir(directory),['orders.json']);
 const corrupt='{"version":1,"orders":[],"receipts":[{"key":"lost","index":0}]}';
 await writeFile(file,corrupt);
 await assert.rejects(readLedger(file),/invalid orders or receipts/);
 assert.equal(await readFile(file,'utf8'),corrupt);
});

test('parallel submissions serialize the read and write and recover after a failed transaction',async()=>{
 let ledger=emptyOrderLedger();
 let fail=true;
 const stored=[];
 const submit=createOrderSubmit({
  read:async()=>ledger,
  save:async next=>{
   if(fail){
    fail=false;
    throw new Error('injected write failure');
   }
   ledger=next;
   stored.push(next);
  }
 });
 const order={customer:'Lin',amount:3};
 const results=await Promise.allSettled([
  submit('same',order),submit('same',order),submit('other',order),submit('same',order),
  submit('same',{...order,amount:9})
 ]);
 assert.equal(results[0].status,'rejected');
 assert.deepEqual(results.slice(1).map(({value})=>value.status),[201,201,201,409]);
 assert.equal(results[3].value.replayed,true);
 assert.deepEqual(results[3].value.body,results[1].value.body);
 assert.equal(stored.length,2);
 assert.deepEqual(ledger.orders.map(({id})=>id),['order-1','order-2']);
 assert.deepEqual(ledger.receipts,[{key:'same',index:0},{key:'other',index:1}]);
});

test('real Git worktrees and HTTP distinguish a correct solution from an unlocked writer',async t=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'devlabs-order-write-worktrees-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo');
 const source=await readFile(new URL('../lib/order-write-contract.mjs',import.meta.url),'utf8');
 await orderWriteWorkspace.prepare(root);
 const first=await orderWriteWorkspace.openLab(root,'submit');
 const starter=await verifyOrderWrite(first.directory);
 assert.equal(starter.passed,false);
 assert.equal(starter.checks.find(({rule})=>rule==='first-write').passed,false);
 await writeFile(path.join(first.directory,'submission.mjs'),source);
 assert.equal((await verifyOrderWrite(first.directory)).passed,true);
 await orderWriteWorkspace.saveDraft(first.directory);
 const second=await orderWriteWorkspace.openLab(root,'replay');
 assert.equal(await readFile(path.join(second.directory,'submission.mjs'),'utf8'),source);
 assert.equal((await verifyOrderWrite(second.directory)).passed,true);
 const final=await orderWriteWorkspace.openLab(root,'concurrent');
 const finalFile=path.join(final.directory,'submission.mjs');
 const unlocked=source.split('export function createOrderSubmit')[0]+`
 export function createOrderSubmit({read,save}){
  return async (key,body)=>{
   const ledger=await read();
   const result=applyOrderSubmission(ledger,key,body);
   if(result.ledger!==ledger){
    await new Promise(resolve=>setTimeout(resolve,150));
    await save(result.ledger);
   }
   return result;
  };
 }`;
 await writeFile(finalFile,unlocked);
 const failing=await verifyOrderWrite(final.directory);
 assert.equal(failing.passed,false);
 assert.equal(failing.checks.find(({rule})=>rule==='concurrent-writes').passed,false);
 await writeFile(finalFile,source);
 await orderWriteWorkspace.saveDraft(final.directory);
 const training=await orderWriteEvidence.run(final.directory,'training');
 assert.equal(training.passed,true,JSON.stringify(training.checks));
 await assert.rejects(orderWriteEvidence.deliver(final.directory),/尚未通过/);
 const assessment=await orderWriteEvidence.run(final.directory,'assessment');
 assert.equal(assessment.passed,true,JSON.stringify(assessment.checks));
 const delivery=await orderWriteEvidence.deliver(final.directory);
 assert.equal(delivery.commit,assessment.commit);
 assert.equal(delivery.assessment,assessment.id);
 await assert.rejects(orderWriteEvidence.run(final.directory,'retention'),/七天后/);
 const {location}=await orderWriteEvidence.read(root);
 await writeFile(path.join(location,assessment.id+'.json'),JSON.stringify({
  ...assessment,at:new Date(Date.now()-8*24*60*60*1000).toISOString()
 }));
 const retention=await orderWriteEvidence.run(final.directory,'retention');
 assert.equal(retention.passed,true,JSON.stringify(retention.checks));
 assert.deepEqual(new Set((await orderWriteEvidence.read(root)).records.map(record=>record.mode)),
  new Set(['training','assessment','delivery','retention']));
});
