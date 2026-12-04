import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createPracticeEvidence} from '../lib/practice-evidence.mjs';
import {practiceRunJournal} from '../lib/practice-run-journal.mjs';
import {createPracticeDeliveryService} from '../lib/practice-deliveries.mjs';
import {collectPracticeCapabilityEvidence} from '../lib/practice-capability-evidence.mjs';
import {collectEngineeringRoute} from '../lib/practice-route.mjs';

const id=number=>'11111111-2222-4333-8444-'+String(number).padStart(12,'0');
const commit='a'.repeat(40);
const deliveryId='delivery-'+commit;
const at='2026-12-01T08:03:00.000Z';

test('one broken order practice receipt does not suppress valid attempts or a prior qualification',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-practice-receipts-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const evidence=createPracticeEvidence({evidenceDirectory:async()=>directory},async()=>({passed:true}));
 const assessment={id:id(1),mode:'assessment',at,passed:true,commit};
 const legacy={id:id(2),mode:'training',at};
 await fs.writeFile(path.join(directory,id(1)+'.json'),JSON.stringify(assessment));
 await fs.writeFile(path.join(directory,id(2)+'.json'),JSON.stringify(legacy));
 await fs.writeFile(path.join(directory,id(3)+'.json'),'{bogus private data');
 await fs.writeFile(path.join(directory,id(4)+'.json'),JSON.stringify({...assessment,at:'not-a-date'}));
 await fs.mkdir(path.join(directory,id(5)+'.json'));
 await fs.writeFile(path.join(directory,'unrelated.json'),'ignored');
 const read=await evidence.read(directory,Date.parse('2026-12-09T08:03:00Z'));
 assert.deepEqual(read.records,[assessment,legacy]);
 assert.deepEqual(read.issues,[{id:id(3),status:'invalid-json'},{id:id(4),status:'invalid-receipt'},{id:id(5),status:'not-regular'}]);
 assert.equal(read.available,true);
 assert.equal(JSON.stringify(read.issues).includes('private data'),false);
 assert.equal(await fs.readFile(path.join(directory,id(3)+'.json'),'utf8'),'{bogus private data');
});

test('delivery refuses an unreadable target receipt and preserves the existing bytes',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-practice-receipt-conflict-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const evidence=createPracticeEvidence({evidenceDirectory:async()=>directory,inspectDelivery:async()=>({commit})});
 const assessment={id:id(1),mode:'assessment',at,passed:true,commit};
 await fs.writeFile(path.join(directory,id(1)+'.json'),JSON.stringify(assessment));
 const target=path.join(directory,deliveryId+'.json');
 await fs.writeFile(target,'existing malformed receipt');
 await assert.rejects(evidence.deliver(directory),/交付回执不可读取/);
 assert.equal(await fs.readFile(target,'utf8'),'existing malformed receipt');
 assert.deepEqual((await fs.readdir(directory)).sort(),[id(1)+'.json',deliveryId+'.json'].sort());
});

test('engineering views keep partial evidence visible and distinguish unreadable linked receipts',async()=>{
 const good={id:id(2),mode:'training',at,lab:'preview',passed:true,commit,
  checks:[{rule:'read-only-preview',passed:true}]};
 const delivery={id:deliveryId,mode:'delivery',at,commit,assessment:id(1)};
 const issue={id:id(1),status:'invalid-json'};
 const read=async track=>track==='order-batch'?
  {records:[good,delivery],issues:[issue],status:'completed'}:{status:'available'};
 const journal=await practiceRunJournal(read);
 assert.equal(journal.entries[0].id,'order-batch:'+id(2));
 assert.deepEqual(journal.issues,[{track:'order-batch',...issue}]);
 const report=await practiceRunJournal(read,new URLSearchParams({integrity:'1'}));
 assert.deepEqual(report.issues,journal.issues);
 const capabilities=await collectPracticeCapabilityEvidence(read);
 assert.deepEqual(capabilities.incomplete,[{track:'order-batch',count:1}]);
 const route=await collectEngineeringRoute(read);
 assert.equal(route.groups.flatMap(group=>group.tracks).find(item=>item.id==='order-batch').unreadableReceipts,1);
 const service=createPracticeDeliveryService(read);
 const detail=await service.detail('order-batch:'+commit);
 assert.deepEqual(detail.integrity,{status:'receipt-unreadable',receiptIssue:'invalid-json'});
 assert.equal(detail.delivery.assessment,null);
 assert.equal((await service.list({track:'order-batch'})).incomplete[0].count,1);
});
