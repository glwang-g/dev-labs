import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {compareOrderRegressionResponse,parseOrderRegressionScenario} from '../lib/order-regression-scenario.mjs';
import {summarizeOrderRegression} from '../lib/order-regression.mjs';

const scenario=(...steps)=>JSON.stringify({version:1,title:'同键重放后的订单列表',steps});

test('a regression scenario preserves concrete assertions across submissions, restarts and reads',()=>{
 const first={action:'submit',key:'daily-19',body:{customer:'Lin',amount:3},expect:{status:201,orderId:'order-1',replayed:false}};
 const replay={...first,expect:{...first.expect,replayed:true}};
 const rejected={action:'submit',key:null,body:null,expect:{status:400,error:'INVALID_KEY'}};
 const list={action:'list',expect:{status:200,orderIds:['order-1']}};
 const steps=[first,{action:'restart'},replay,rejected,list];
 assert.deepEqual(parseOrderRegressionScenario(scenario(...steps)).steps,steps);
});

test('an order scenario restricts step count, actions and assertions without preventing deliberately invalid orders',()=>{
 const list={action:'list',expect:{status:200}};
 assert.throws(()=>parseOrderRegressionScenario('{broken'),/有效的 JSON/);
 assert.throws(()=>parseOrderRegressionScenario(scenario(...Array(25).fill(list))),/1 至 24/);
 assert.throws(()=>parseOrderRegressionScenario(scenario({action:'restart'})),/至少需要一次/);
 assert.throws(()=>parseOrderRegressionScenario(scenario({...list,url:'https://example.test/'})),/不支持的请求字段/);
 assert.throws(()=>parseOrderRegressionScenario(scenario({...list,expect:{status:200,replayed:true}})),/不支持的断言/);
 assert.throws(()=>parseOrderRegressionScenario(scenario({...list,expect:{status:200,orderIds:'order-1'}})),/订单编号列表/);
 assert.doesNotThrow(()=>parseOrderRegressionScenario(scenario(
  {action:'submit',key:'bad key',body:{amount:-1},expect:{status:400,error:'INVALID_KEY'}}
 )));
});

test('regression comparisons report concrete differences and preserve order and boolean assertions',()=>{
 assert.deepEqual(compareOrderRegressionResponse({status:201,orderId:'order-1',replayed:false},
  {status:201,replayed:false,body:{order:{id:'order-1'}}}),[]);
 assert.deepEqual(compareOrderRegressionResponse({status:200,orderIds:['order-2','order-1']},
  {status:200,body:{orders:[{id:'order-1'},{id:'order-2'}]}}),[
  {field:'orderIds',expected:['order-2','order-1'],actual:['order-1','order-2']}
 ]);
 assert.deepEqual(compareOrderRegressionResponse({status:400,error:'INVALID_KEY'},{status:201}),[
  {field:'status',expected:400,actual:201},{field:'error',expected:'INVALID_KEY',actual:null}
 ]);
});

test('the regression CLI runs real HTTP from a Git draft and binds evidence without changing the learner ledger',async t=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-regression-'));
 t.after(()=>fs.rm(temporary,{recursive:true,force:true}));
 const root=path.join(temporary,'exercise');
 const invoke=async (tool,...args)=>{
  const file=fileURLToPath(new URL('../tools/'+tool+'.mjs',import.meta.url));
  const {stdout}=await promisify(execFile)(process.execPath,[file,...args],{timeout:20000});
  return JSON.parse(stdout);
 };
 const tool=(...args)=>invoke('order-regression',...args);
 await invoke('order-write','prepare',root);
 const lab=(await invoke('order-write','lab',root,'concurrent')).directory;
 const file=path.join(lab,'submission.mjs');
 const reference=await fs.readFile(new URL('../lib/order-write-contract.mjs',import.meta.url),'utf8');
 await fs.writeFile(file,reference);
 const saved=await invoke('order-write','save',lab);
 const ledger=path.join(lab,'data','orders.json');
 await fs.writeFile(ledger,'learner ledger sentinel');
 const filePath=path.join(temporary,'case.json');
 const weak=await tool('sample');
 await fs.writeFile(filePath,JSON.stringify(weak));
 assert.equal((await tool('check',filePath)).steps,3);
 const weakResult=await tool('run',lab,filePath);
 assert.equal(weakResult.commit,saved.commit);
 assert.equal(weakResult.committed,true);
 assert.deepEqual(weakResult.faults.map(({status})=>status),['detected','missed','missed']);
 assert.deepEqual((await tool('practice',root,weakResult.id)).exercises.map(({id})=>id),['overwrite','restart-receipt']);

 const [submit,replay,list]=weak.steps;
 const conflict={...submit,body:{...submit.body,amount:8},expect:{status:409,error:'KEY_CONFLICT'}};
 await fs.writeFile(filePath,scenario(submit,replay,conflict,{action:'restart'},replay,list));
 const strong=await tool('run',lab,filePath);
 assert.equal(strong.learner.status,'matched');
 assert.deepEqual(strong.faults.map(({status,step})=>[status,step]),[['detected',2],['detected',3],['detected',5]]);
 assert.notEqual(strong.scenarioHash,weakResult.scenarioHash);

 await fs.writeFile(file,reference.replace('status:409','status:400'));
 await assert.rejects(tool('run',lab,filePath),error=>{
  const output=JSON.parse(error.stdout);
  assert.equal(output.reference.status,'matched');
  assert.equal(output.learner.status,'mismatch');
  assert.equal(output.learner.step,3);
  assert.equal(output.committed,false);
  assert.equal(output.commit,saved.commit);
  assert.notEqual(output.revision,strong.revision);
  return true;
 });
 await fs.writeFile(filePath,scenario({...submit,expect:{status:400}}));
 await assert.rejects(tool('run',lab,filePath),error=>{
  const output=JSON.parse(error.stdout);
  assert.equal(output.reference.status,'mismatch');
  assert.equal(output.learner,null);
  assert.deepEqual(output.faults,[]);
  return true;
 });
 assert.equal(await fs.readFile(ledger,'utf8'),'learner ledger sentinel');
 const history=(await tool('evidence',root)).records;
 assert.equal(history.length,4);
 assert.equal((await summarizeOrderRegression(root)).last.reference,'mismatch');
 assert.deepEqual((await invoke('order-write','evidence',root)).records,[]);
});
