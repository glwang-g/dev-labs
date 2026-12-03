import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {orderWriteWorkspace} from '../lib/order-write-workspace.mjs';
import {orderWriteEvidence} from '../lib/order-write-evidence.mjs';
import {createPracticeDeliveryService} from '../lib/practice-deliveries.mjs';
import {collectPracticeDeliveries,indexPracticeDeliveries,selectPracticeDelivery} from '../lib/practice-delivery-index.mjs';

const commit='a'.repeat(40);
const alternate='e'.repeat(64);
const revision='b'.repeat(64);
const at='2026-12-03T08:00:00.000Z';

function pair(lab='concurrent',hash=commit,when=at){
 return [
  {id:'assessment-'+hash,at:when,mode:'assessment',commit:hash,lab,revision,passed:true,committed:true,
   checks:[{rule:'private-check'}]},
  {id:'delivery-'+hash,at:when,mode:'delivery',commit:hash,assessment:'assessment-'+hash}
 ];
}

test('delivery index ties stable identifiers to the exact passing assessment and retains detached records',()=>{
 const valid=pair();
 const record=indexPracticeDeliveries('order-write',valid)[0];
 assert.deepEqual(record,{
  id:'order-write:'+commit,track:'order-write',title:'订单写入与安全重试',lab:'concurrent',
  commit,at,status:'bound',assessment:{id:'assessment-'+commit,at,revision}
 });
 assert.equal(indexPracticeDeliveries('order-write',[valid[1]])[0].status,'receipt-missing');
 for(const change of [{commit:alternate},{passed:false},{lab:'submit'},{committed:false},{revision:'bad'}]){
  assert.equal(indexPracticeDeliveries('order-write',[{...valid[0],...change},valid[1]])[0].status,'receipt-mismatch');
 }
 assert.deepEqual(indexPracticeDeliveries('order-write',[{...valid[1],id:'arbitrary'}]),[]);
 assert.throws(()=>selectPracticeDelivery([record],commit),/已登记/);
 assert.equal(selectPracticeDelivery([record],record.id),record);
});

test('delivery query sorts historical revisions and isolates unavailable tracks',async()=>{
 const older=pair('concurrent',alternate,'2026-12-01T08:00:00.000Z');
 const read=async track=>{
  if(track==='order-file')throw new Error('unreadable');
  if(track==='order-write')return [...older,...pair()];
  if(track==='order-trace')return pair('lookup',commit,'2026-12-02T08:00:00.000Z');
  return [];
 };
 const {items,unavailable}=await collectPracticeDeliveries(read);
 assert.deepEqual(items.map(item=>item.id),['order-write:'+commit,'order-trace:'+commit,'order-write:'+alternate]);
 assert.deepEqual(unavailable,['order-file']);
 assert.deepEqual((await collectPracticeDeliveries(read,{track:'order-write',query:' EEEEEEE '})).items.map(item=>item.commit),[alternate]);
 assert.equal((await collectPracticeDeliveries(read,{query:'请求诊断'})).items.length,1);
});

test('historical delivery verification reads exact Git bytes and leaves newer drafts and state untouched',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-delivery-index-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo');
 await orderWriteWorkspace.prepare(root);
 const lab=(await orderWriteWorkspace.openLab(root,'concurrent')).directory;
 const file=path.join(lab,'submission.mjs');
 const source='// Original commit plus trailing whitespace  \n\n';
 await fs.writeFile(file,source);
 const saved=await orderWriteWorkspace.saveDraft(lab);
 const digest=createHash('sha256').update(source).digest('hex');
 const current='// Incomplete draft\n';
 await fs.writeFile(file,current);
 const verified=await orderWriteWorkspace.inspectDeliveredRevision(root,saved.commit,digest);
 assert.equal(verified.status,'verified');
 assert.equal(verified.filename,'submission.mjs');
 assert.equal(verified.source,source);
 assert.match(verified.diff,/Original commit/);
 assert.equal(await fs.readFile(file,'utf8'),current);
 assert.equal((await orderWriteWorkspace.inspectDeliveredRevision(root,saved.commit,revision)).status,'source-mismatch');
 assert.equal((await orderWriteWorkspace.inspectDeliveredRevision(root,commit,digest)).status,'commit-missing');
 await assert.rejects(orderWriteWorkspace.inspectDeliveredRevision(root,'HEAD',digest),/完整提交号/);
});

test('delivery reviews compare two actual commits and rerun the recorded revision without using a dirty worktree',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-delivery-review-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo');
 await orderWriteWorkspace.prepare(root);
 const lab=(await orderWriteWorkspace.openLab(root,'concurrent')).directory;
 const file=path.join(lab,'submission.mjs');
 const source=await fs.readFile(new URL('../lib/order-write-contract.mjs',import.meta.url),'utf8');
 async function deliver(code){
  await fs.writeFile(file,code);
  await orderWriteWorkspace.saveDraft(lab);
  assert.equal((await orderWriteEvidence.run(lab,'assessment')).passed,true);
  return 'order-write:'+(await orderWriteEvidence.deliver(lab)).commit;
 }
 const first=await deliver(source);
 const second=await deliver(source+'\n// Reviewed revision\n');
 const missing='order-write:'+commit;
 const service=createPracticeDeliveryService(async track=>track==='order-write'?
  {directory:root,records:[...(await orderWriteEvidence.read(root)).records,...pair()]}:{records:[]});
 await fs.writeFile(file,'invalid draft deliberately stays in worktree');
 assert.equal((await service.detail(first)).integrity.status,'verified');
 assert.equal((await service.detail(missing)).integrity.status,'commit-missing');
 await assert.rejects(service.reverify(missing),/完整核验/);
 const comparison=await service.compare(first,second);
 assert.match(comparison.comparison.diff,/\+\/\/ Reviewed revision/);
 const review=await service.reverify(first);
 assert.equal(review.status,'passed');
 assert.equal(review.commit,first.split(':')[1]);
 assert.ok(review.checks.some(check=>check.rule==='competing-payloads'));
 assert.deepEqual((await service.detail(first)).reviews,[review]);
 assert.deepEqual((await service.detail(second)).reviews,[]);
 assert.equal(await fs.readFile(file,'utf8'),'invalid draft deliberately stays in worktree');
 assert.equal((await orderWriteEvidence.read(root)).records.length,4);
});
