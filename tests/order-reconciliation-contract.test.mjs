import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {reconcileOrders,reportFreshness} from '../lib/order-reconciliation-contract.mjs';

const orders=(...rows)=>({version:1,orders:rows.map(([id,amount,status='paid'])=>({id,amount,status}))});
const payments=(...rows)=>({version:1,payments:rows.map(([id,orderId,amount])=>({id,orderId,amount}))});

test('order reconciliation identifies five independent discrepancy kinds in stable order',()=>{
 const local=orders(['correct',22],['amount',7],['absent',4],['duplicate',3],['inactive',9,'refunded']);
 const provider=payments(['p6','unknown',8],['p3','duplicate',1],['p5','inactive',9],
  ['p2','amount',6],['p4','duplicate',2],['p1','correct',22]);
 const report=reconcileOrders(local,provider);
 assert.deepEqual(report.differences.map(({orderId,kind})=>[orderId,kind]),[
  ['absent','missing-payment'],['amount','amount-mismatch'],['duplicate','multiple-payments'],
  ['inactive','unexpected-payment'],['unknown','missing-order']
 ]);
 assert.deepEqual(report.differences[2],{orderId:'duplicate',kind:'multiple-payments',orderStatus:'paid',
  expected:'3',actual:'3',paymentIds:['p3','p4']});
 assert.deepEqual(report.totals,{expected:'36',actual:'48',difference:'12'});
 assert.deepEqual(reconcileOrders({...local,orders:[...local.orders].reverse()},
  {...provider,payments:[...provider.payments].reverse()}),report);
});

test('order reconciliation rejects duplicated identities and retains exact multi-order totals beyond safe integers',()=>{
 const max=Number.MAX_SAFE_INTEGER;
 const large=reconcileOrders(orders(['__proto__',max],['B',max]),payments(['ref-1','__proto__',max]));
 assert.deepEqual(large.totals,{expected:'18014398509481982',actual:'9007199254740991',difference:'-9007199254740991'});
 assert.deepEqual(reconcileOrders(orders(['x',4],['x',4]),payments()),{error:'DUPLICATE_ORDER',index:1,id:'x'});
 assert.deepEqual(reconcileOrders(orders(['x',4]),payments(['p','x',1],['p','x',3])),
  {error:'DUPLICATE_PAYMENT',index:1,id:'p'});
 assert.deepEqual(reconcileOrders(orders(['x',4]),payments(['p','x',0.1])),{error:'INVALID_PAYMENTS',index:0});
 assert.deepEqual(reconcileOrders({version:2,orders:[]},payments()),{error:'INVALID_ORDERS'});
 assert.deepEqual(reconcileOrders(orders(['zero',0]),payments(['p','zero',0])).differences,[]);
});

test('report freshness distinguishes changing either source from a malformed or absent source',()=>{
 const receipt={orders:'one',payments:'two'};
 assert.equal(reportFreshness(receipt,{...receipt}),'current');
 assert.equal(reportFreshness(receipt,{...receipt,orders:'three'}),'stale');
 assert.equal(reportFreshness(receipt,{...receipt,payments:'three'}),'stale');
 assert.equal(reportFreshness(receipt,null),'unavailable');
});

test('reconciliation CLI verifies real reports, rejects timestamp-only freshness and preserves separate evidence',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-order-reconciliation-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo');
 const tool=fileURLToPath(new URL('../tools/order-reconciliation.mjs',import.meta.url));
 const cli=async (...args)=>{
  const {stdout}=await promisify(execFile)(process.execPath,[tool,...args],{timeout:20000});
  return JSON.parse(stdout);
 };
 const source=await fs.readFile(new URL('../lib/order-reconciliation-contract.mjs',import.meta.url),'utf8');
 await cli('prepare',root);
 const first=(await cli('lab',root,'match')).directory;
 await assert.rejects(cli('verify',first),error=>JSON.parse(error.stdout).checks.some(({rule,passed})=>rule==='classify-differences'&&!passed));
 assert.ok((await cli('practice',first)).exercises.some(item=>item.rule==='classify-differences'&&item.task));
 await fs.writeFile(path.join(first,'reconciliation.mjs'),source);
 assert.equal((await cli('verify',first)).passed,true);
 await cli('save',first);
 const summary=(await cli('lab',root,'summarize')).directory;
 assert.equal((await cli('verify',summary)).passed,true);
 const final=(await cli('lab',root,'persist')).directory;
 const code=path.join(final,'reconciliation.mjs');
 const alwaysCurrent=source.split('export function reportFreshness')[0]+
  "export function reportFreshness(){return 'current';}";
 await fs.writeFile(code,alwaysCurrent);
 await assert.rejects(cli('verify',final),error=>JSON.parse(error.stdout).checks.some(({rule,passed})=>rule==='snapshot-binding'&&!passed));
 assert.ok((await cli('practice',final)).exercises.some(item=>item.rule==='snapshot-binding'&&item.task));
 await fs.writeFile(code,source);
 const saved=await cli('save',final);
 const qualification=await cli('assess',final);
 assert.equal(qualification.commit,saved.commit);
 assert.ok(qualification.checks.some(({rule,passed})=>rule==='independent-differences'&&passed));
 assert.equal((await cli('deliver',final)).assessment,qualification.id);
 await assert.rejects(cli('retest',final),/七天后/);
 const receipt=path.join(root,'.git','devlabs-reconciliation-evidence',qualification.id+'.json');
 await fs.writeFile(receipt,JSON.stringify({...qualification,at:new Date(Date.now()-8*86400000).toISOString()}));
 const retest=await cli('retest',final);
 assert.ok(retest.checks.some(({rule,passed})=>rule==='invalid-preserves-report'&&passed));
 assert.ok(retest.checks.some(({rule,passed})=>rule==='restart-report'&&passed));
 assert.deepEqual(new Set((await cli('evidence',root)).records.map(record=>record.mode)),
  new Set(['training','assessment','retention','delivery']));
});
