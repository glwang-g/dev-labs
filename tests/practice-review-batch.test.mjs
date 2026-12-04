import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPracticeDeliveryService,readLocalPracticeEvidence} from '../lib/practice-deliveries.mjs';
import {createPracticeReviewBatch,nextPracticeBatchItem,savePracticeBatchResult,summarizePracticeReviewBatch} from '../lib/practice-review-batch.mjs';

const deliveries=['order-batch:'+'a'.repeat(40),'order-trace:'+'b'.repeat(64)];
const at='2026-12-04T08:00:00.000Z';

test('batch selection creates an ordered list with stable distinct review identifiers',()=>{
 let sequence=0;
 const batch=createPracticeReviewBatch(deliveries,{clock:()=>Date.parse(at),identifier:()=>String(++sequence)});
 assert.equal(batch.id,'1');
 assert.deepEqual(batch.items.map(item=>item.reviewId),['2','3']);
 assert.equal(nextPracticeBatchItem(batch).deliveryId,deliveries[0]);
 assert.throws(()=>createPracticeReviewBatch([deliveries[0],deliveries[0]]),/不同/);
 assert.throws(()=>createPracticeReviewBatch(['order-batch:HEAD']),/无效/);
 assert.throws(()=>createPracticeReviewBatch(['__proto__:'+'a'.repeat(40)]),/无效/);
});

test('a saved batch resumes at its first pending delivery and keeps prior review outcomes distinct',()=>{
 const original=createPracticeReviewBatch(deliveries);
 const receipt=(item,status)=>({id:item.reviewId,deliveryId:item.deliveryId,commit:item.commit,status,at});
 assert.throws(()=>savePracticeBatchResult(original,receipt(original.items[1],'passed')),/批次顺序/);
 const first=receipt(original.items[0],'failed');
 const checkpoint=savePracticeBatchResult(original,first);
 assert.equal(original.items[0].result,null);
 const restored=JSON.parse(JSON.stringify(checkpoint));
 assert.equal(savePracticeBatchResult(restored,first),restored);
 assert.throws(()=>savePracticeBatchResult(restored,{...first,status:'passed'}),/不同的复验/);
 assert.equal(summarizePracticeReviewBatch(restored).next,deliveries[1]);
 const finished=savePracticeBatchResult(restored,receipt(restored.items[1],'unavailable'));
 assert.deepEqual(summarizePracticeReviewBatch(finished).totals,{pending:0,passed:0,failed:1,unavailable:1});
 assert.equal(nextPracticeBatchItem(finished),null);
});

test('a fresh CLI process resumes across tracks using durable receipts and rejects mismatched collisions',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-review-batch-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const tool=fileURLToPath(new URL('../tools/practice.mjs',import.meta.url));
 const cli=async(...args)=>JSON.parse((await promisify(execFile)(process.execPath,[tool,...args],{timeout:25000})).stdout);
 const makeDelivery=async(track,lab,filename)=>{
  const root=path.join(directory,track);
  await cli(track,'prepare',root);
  const checkout=(await cli(track,'lab',root,lab)).directory;
  await fs.copyFile(new URL('../lib/'+track+'-contract.mjs',import.meta.url),path.join(checkout,filename));
  await cli(track,'save',checkout);
  assert.equal((await cli(track,'assess',checkout)).passed,true);
  const {commit}=await cli(track,'deliver',checkout);
  return track+':'+commit;
 };
 const deliveryIds=await Promise.all([makeDelivery('order-batch','overlap','batch.mjs'),
  makeDelivery('order-reconciliation','persist','reconciliation.mjs')]);
 await assert.rejects(cli('batch','create',directory,deliveries[0]),/交付预检未通过/);
 const batch=await cli('batch','create',directory,...deliveryIds);
 assert.equal((await cli('batch','list',directory)).items[0].id,batch.id);
 assert.equal(batch.totals.pending,2);
 const service=createPracticeDeliveryService(async track=>{
  const root=path.join(directory,track);
  return {directory:root,...await readLocalPracticeEvidence(track,root)};
 });
 const [first,second]=batch.items;
 const modules=new URL('../lib/practice-deliveries.mjs',import.meta.url).href;
 const interrupted=`
  import path from 'node:path';
  import {createPracticeDeliveryService,readLocalPracticeEvidence} from ${JSON.stringify(modules)};
  const [directory,deliveryId,reviewId]=process.argv.slice(1);
  const service=createPracticeDeliveryService(async track=>{
   const root=path.join(directory,track);
   return {directory:root,...await readLocalPracticeEvidence(track,root)};
  });
  await service.reverify(deliveryId,{reviewId});
  process.exit(42);
 `;
 await assert.rejects(promisify(execFile)(process.execPath,['--input-type=module','-e',interrupted,directory,
  first.deliveryId,first.reviewId],{timeout:25000}),{code:42});
 const firstReview=await service.recordedReview(first.deliveryId,first.reviewId);
 const restored=await cli('batch','show',directory,batch.id);
 assert.equal(restored.next,second.deliveryId);
 const finished=await cli('batch','run',directory,batch.id,'--next');
 assert.deepEqual(finished.totals,{pending:0,passed:2,failed:0,unavailable:0});
 assert.deepEqual(await cli('batch','run',directory,batch.id),finished);
 assert.deepEqual((await service.detail(first.deliveryId)).reviews,[firstReview]);
 const next=await cli('batch','create',directory,first.deliveryId);
 const collision=path.join(directory,'order-batch','.git','devlabs-batch-evidence','delivery-reviews',
  first.commit+'-'+next.items[0].reviewId+'.json');
 await fs.writeFile(collision,JSON.stringify({...firstReview,id:next.items[0].reviewId,deliveryId:second.deliveryId}));
 await assert.rejects(cli('batch','run',directory,next.id),/复验回执与交付不一致/);
 assert.equal(JSON.parse(await fs.readFile(collision,'utf8')).deliveryId,second.deliveryId);
});
