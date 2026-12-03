import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchOrderApiContract,orderApiContract} from '../lib/order-api-contract.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

test('order API contract retains legacy responses and detects filtering after pagination',()=>{
 const first={id:1,customer:'Ada',status:'paid',amount:3};
 const between={id:2,customer:'Bo',status:'paid',amount:12};
 const last={id:3,customer:'Ada',status:'paid',amount:5};
 const cancelled={id:4,customer:'Ada',status:'cancelled',amount:30};
 const expected=orderApiContract([first,between,cancelled,last]);
 assert.deepEqual(expected.find(item=>item.rule==='legacy-list').body,[first,between,last]);
 assert.deepEqual(expected.find(item=>item.rule==='legacy-summary').body,{total:20});
 assert.deepEqual(expected.find(item=>item.rule==='page-filter-first').body,{
  data:[last],pagination:{limit:1,offset:1,total:2}
 });
 const observed=Object.fromEntries(expected.map(({rule,status,body})=>[rule,{status,body}]));
 assert.ok(matchOrderApiContract(expected,observed).every(item=>item.passed));
 observed['legacy-list'].body={data:[first,between,last]};
 observed['page-filter-first'].body={data:[],pagination:{limit:1,offset:1,total:2}};
 assert.deepEqual(matchOrderApiContract(expected,observed).filter(item=>!item.passed).map(item=>item.rule),[
  'legacy-list','page-filter-first'
 ]);
});

test('order API Labs verify HTTP, preserve drafts and bind delivery to independent evidence',async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-api-labs-'));
 const root=path.join(temporary,'exercise');
 const tool=fileURLToPath(new URL('../tools/order-api.mjs',import.meta.url));
 const run=(action,...args)=>spawnSync(process.execPath,[tool,action,...args],{encoding:'utf8',timeout:15000});
 const read=result=>{
  assert.equal(result.status,0,result.stderr||result.stdout);
  return JSON.parse(result.stdout);
 };
 try{
  read(run('prepare',root));
  assert.equal(run('prepare',root).status,1);
  const baseline=read(run('baseline',root));
  assert.ok(baseline.checks.every(check=>check.passed));
  assert.ok(baseline.observations.every(item=>item.actual.status===200));
  const first=read(run('lab',root,'pagination')).directory;
  const failure=run('verify',first);
  assert.equal(failure.status,1);
  assert.ok(read(run('practice',first)).exercises.some(item=>item.rule==='page-default'));
  const file=path.join(first,'app.mjs');
  const starter=await fs.readFile(file,'utf8');
  const valid=starter.replace("!['/orders','/summary']","!['/orders','/summary','/v2/orders']").replace(
   "   return send(200,customer===null?paid:paid.filter(order=>order.customer===customer));",
   `   const selected=customer===null?paid:paid.filter(order=>order.customer===customer);
   if(url.pathname!=='/v2/orders')return send(200,selected);
   const limitRaw=url.searchParams.get('limit')??'20';
   const offsetRaw=url.searchParams.get('offset')??'0';
   const limit=Number(limitRaw),offset=Number(offsetRaw);
   if(!/^\\d+$/.test(limitRaw)||!/^\\d+$/.test(offsetRaw)||limit<1||limit>100||!Number.isSafeInteger(offset))return send(400,{error:'query'});
   return send(200,{data:selected.slice(offset,offset+limit),pagination:{limit,offset,total:selected.length}});`);
  await fs.writeFile(file,valid);
  const {commit}=read(run('save',first));
  await fs.writeFile(file,valid+'\n// Uncommitted note\n');
  const filter=read(run('lab',root,'filters')).directory;
  assert.equal(await fs.readFile(path.join(filter,'app.mjs'),'utf8'),valid);
  assert.equal(read(run('lab',root,'pagination')).directory,first);
  assert.match(await fs.readFile(file,'utf8'),/Uncommitted note/);
  const migration=read(run('lab',root,'migration')).directory;
  assert.equal(read(run('verify',migration)).commit,commit);
  const independent=read(run('assess',migration));
  assert.equal(independent.observations,undefined);
  assert.ok(independent.passed);
  assert.equal(run('retest',migration).status,1);
  const record=path.join(root,'.git','devlabs-api-evidence',independent.id+'.json');
  await fs.writeFile(record,JSON.stringify({...independent,at:new Date(Date.now()-8*86400000).toISOString()}));
  assert.equal(read(run('retest',migration)).mode,'retention');
  const delivery=read(run('deliver',migration));
  assert.equal(delivery.assessment,independent.id);
  assert.deepEqual(read(run('deliver',migration)),delivery);
  assert.ok(read(run('evidence',root)).records.some(item=>item.mode==='training'&&item.observations.length));
  const migrationFile=path.join(migration,'app.mjs');
  await fs.writeFile(migrationFile,valid.replace('data:selected.slice(offset,offset+limit)',
   'data:paid.slice(offset,offset+limit).filter(order=>customer===null||order.customer===customer)'));
  read(run('save',migration));
  const bad=run('assess',migration);
  assert.equal(bad.status,1);
  assert.equal(JSON.parse(bad.stdout).checks.find(item=>item.rule==='page-filter-first').passed,false);
  assert.equal(run('deliver',migration).status,1);
 }finally{await fs.rm(temporary,{recursive:true,force:true});}
});
