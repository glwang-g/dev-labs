import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeOrderFile,indexOrders} from '../lib/order-file-contract.mjs';
import {migrate,preview,restore} from '../lib/order-file-migration.mjs';
import {digest,writeAtomically} from '../templates/order-file/atomic.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const item=(id,amount=3)=>({id,customer:'Ada',status:'paid',amount});

test('order file formats preserve record order and distinguish invalid documents',()=>{
 const orders=[item(10),item('__proto__'),item(2)];
 assert.deepEqual(decodeOrderFile(JSON.stringify(orders)),{version:1,orders});
 const indexed=indexOrders(orders);
 assert.deepEqual(indexed.orderIds,['10','__proto__','2']);
 assert.equal(Object.hasOwn(indexed.byId,'__proto__'),true);
 assert.deepEqual(decodeOrderFile(JSON.stringify(indexed)),{version:2,orders});
 assert.throws(()=>indexOrders([item(2),item('2')]),{code:'DATA_DUPLICATE_ID'});
 assert.throws(()=>indexOrders([item(2,-1)]),{code:'DATA_RECORD'});
 assert.throws(()=>decodeOrderFile('bad'),{code:'DATA_JSON'});
 assert.throws(()=>decodeOrderFile('{"version":3}'),{code:'DATA_VERSION'});
 assert.throws(()=>decodeOrderFile(JSON.stringify({...indexed,orderIds:['10','10','2']})),{code:'DATA_INDEX'});
});

test('pre-commit failures and concurrent migration attempts leave a recoverable file',async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-atomic-orders-'));
 try{
  const file=path.join(folder,'orders.json');
  const original=JSON.stringify([item(8),item(1)]);
  await fs.writeFile(file,original);
  await assert.rejects(writeAtomically(file,'partial',{beforeCommit(){
   throw new Error('injected failure after writing the temporary file');
  }}),/injected failure/);
  assert.deepEqual(await fs.readdir(folder),['orders.json']);
  assert.equal(await fs.readFile(file,'utf8'),original);
  const plan=await preview(file);
  const results=await Promise.allSettled([migrate(file,plan.revision),migrate(file,plan.revision)]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.ok(['DATA_BUSY','DATA_CHANGED'].includes(results.find(result=>result.status==='rejected').reason.code));
  const current=await fs.readFile(file);
  assert.equal(decodeOrderFile(current).version,2);
  assert.equal((await restore(file,plan.revision,digest(current))).revision,plan.revision);
  assert.equal(await fs.readFile(file,'utf8'),original);
 }finally{await fs.rm(folder,{recursive:true,force:true});}
});

test('file migration worktrees assess real HTTP and retain evidence for the exact Git delivery',async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-file-labs-'));
 const root=path.join(temporary,'exercise');
 const tool=fileURLToPath(new URL('../tools/order-file.mjs',import.meta.url));
 const run=(action,...args)=>spawnSync(process.execPath,[tool,action,...args],{encoding:'utf8',timeout:15000});
 const read=result=>{
  assert.equal(result.status,0,result.stderr||result.stdout);
  return JSON.parse(result.stdout);
 };
 try{
  read(run('prepare',root));
  assert.deepEqual(read(run('labs')).map(item=>item.id),['read','migrate','recover']);
  const learning=read(run('lab',root,'read')).directory;
  assert.equal(run('verify',learning).status,1);
  assert.ok(read(run('practice',learning)).exercises.some(item=>item.rule==='indexed-http'));
  const contract=await fs.readFile(new URL('../lib/order-file-contract.mjs',import.meta.url),'utf8');
  const implementation=await fs.readFile(new URL('../lib/order-file-migration.mjs',import.meta.url),'utf8');
  const reference=contract+'\n'+implementation.replace(/^import .*order-file-contract.*\n/m,'')
   .replace('../templates/order-file/atomic.mjs','./atomic.mjs').replace('export {decodeOrderFile};','');
  await fs.writeFile(path.join(learning,'migration.mjs'),reference);
  const {commit}=read(run('save',learning));
  const migration=read(run('lab',root,'migrate')).directory;
  assert.ok(read(run('verify',migration)).checks.some(c=>c.rule==='atomic-migration'&&c.passed));
  const recovery=read(run('lab',root,'recover')).directory;
  const assessment=read(run('assess',recovery));
  assert.equal(assessment.commit,commit);
  assert.ok(assessment.checks.some(c=>c.rule==='reject-poisoned-migration-backup'&&c.passed));
  assert.equal(run('retest',recovery).status,1);
  const receipt=path.join(root,'.git','devlabs-file-evidence',assessment.id+'.json');
  await fs.writeFile(receipt,JSON.stringify({...assessment,at:new Date(Date.now()-8*86400000).toISOString()}));
  assert.ok(read(run('retest',recovery)).checks.some(c=>c.rule==='empty-index'&&c.passed));
  const delivery=read(run('deliver',recovery));
  assert.equal(delivery.assessment,assessment.id);
  const current=path.join(recovery,'migration.mjs');
  await fs.writeFile(current,reference.replace('if(source.revision!==revision)','if(false)'));
  read(run('save',recovery));
  const failure=run('assess',recovery);
  assert.equal(failure.status,1);
  assert.equal(JSON.parse(failure.stdout).checks.find(c=>c.rule==='reject-stale-recovery').passed,false);
  assert.equal(run('deliver',recovery).status,1);
 }finally{await fs.rm(temporary,{recursive:true,force:true});}
});
