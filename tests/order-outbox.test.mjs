import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createLocalPracticeDeliveryService} from '../lib/practice-deliveries.mjs';
import {orderOutboxWorkspace as workspace} from '../lib/order-outbox-workspace.mjs';
import {orderOutboxEvidence as evidence} from '../lib/order-outbox-evidence.mjs';
import {verifyOrderOutboxDraft} from '../lib/order-outbox-verify.mjs';

test('outbox Git Labs verify HTTP redelivery through loss, restart and delayed retry',async t=>{
 const temporary=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-outbox-')));
 t.after(()=>fs.rm(temporary,{recursive:true,force:true}));
 const root=path.join(temporary,'exercise');
 const solution=await fs.readFile(new URL('../lib/order-outbox-contract.mjs',import.meta.url),'utf8');
 await workspace.prepare(root);
 const first=await workspace.openLab(root,'identity');
 assert.equal((await evidence.run(first.directory,'training')).passed,false);
 await fs.writeFile(path.join(first.directory,'outbox.mjs'),solution);
 await workspace.saveDraft(first.directory);
 assert.equal((await evidence.run(first.directory,'training')).passed,true);

 const second=await workspace.openLab(root,'dispatch');
 assert.equal(await fs.readFile(path.join(second.directory,'outbox.mjs'),'utf8'),solution);
 assert.equal((await evidence.run(second.directory,'training')).passed,true);
 const final=await workspace.openLab(root,'recover');
 const file=path.join(final.directory,'outbox.mjs');
 const noDedupe=solution.replace('return sameEvent(previous,event)?{status:200,replayed:true,receipts}:',
  'return sameEvent(previous,event)?{status:201,replayed:false,receipts:[...receipts,event]}:');
 const treatsLossAsSuccess=solution.replace("eventId?'delivered':'retry'", "eventId||receipt===null?'delivered':'retry'");
 for(const [source,rule] of [[noDedupe,'receiver-dedupe'],[treatsLossAsSuccess,'acknowledgement-lost']]){
  assert.notEqual(source,solution);
  const result=await verifyOrderOutboxDraft({...await workspace.inspectDraft(final.directory),source},{mode:'assessment'});
  assert.equal(result.passed,false);
  assert.ok(result.checks.some(check=>check.rule===rule&&!check.passed),JSON.stringify(result));
 }
 const ignoresReceiptId=solution.replace('&&receipt.eventId===eventId','');
 assert.notEqual(ignoresReceiptId,solution);
 const invalidTraining=await verifyOrderOutboxDraft({...await workspace.inspectDraft(final.directory),source:ignoresReceiptId});
 assert.equal(invalidTraining.passed,false);
 assert.ok(invalidTraining.checks.some(check=>check.rule==='acknowledgement-identity'&&!check.passed));
 await fs.writeFile(file,solution.replace('const eventId=next.event.id;','const eventId=next.event.id;\n // Check the final delivery revision.'));
 await assert.rejects(evidence.run(final.directory,'assessment'),/请保存/);
 const {commit}=await workspace.saveDraft(final.directory);
 assert.equal((await evidence.run(final.directory,'training')).passed,true);
 const assessment=await evidence.run(final.directory,'assessment');
 assert.equal(assessment.passed,true,JSON.stringify(assessment));
 assert.equal(assessment.commit,commit);
 assert.equal((await evidence.deliver(final.directory)).assessment,assessment.id);
 await assert.rejects(evidence.run(final.directory,'retention'),/七天/);
 const location=await workspace.evidenceDirectory(root);
 await fs.writeFile(path.join(location,assessment.id+'.json'),
  JSON.stringify({...assessment,at:new Date(Date.now()-8*86400000).toISOString()}));
 const retained=await evidence.run(final.directory,'retention');
 assert.equal(retained.passed,true,JSON.stringify(retained));
 assert.ok(retained.checks.some(check=>check.rule==='retention-backoff'&&check.passed));
 assert.deepEqual(new Set((await evidence.read(root)).records.map(record=>record.mode)),
  new Set(['training','assessment','retention','delivery']));
 const deliveries=createLocalPracticeDeliveryService(root);
 const id='order-outbox:'+commit;
 assert.equal((await deliveries.detail(id)).integrity.status,'verified');
 assert.equal((await deliveries.reverify(id)).status,'passed');
});
