import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {orderLaunchConfig} from '../lib/order-launch-config.mjs';

test('order launch configuration preserves default behavior and rejects invalid settings before listening',()=>{
 const root=path.resolve('example-order-launch');
 assert.deepEqual(orderLaunchConfig(root),{host:'127.0.0.1',port:4318,dataFile:path.join(root,'data','orders.json')});
 assert.deepEqual(orderLaunchConfig(root,{ORDERS_PORT:'0',ORDERS_DATA_FILE:'other-1.json'}),{
  host:'127.0.0.1',port:0,dataFile:path.join(root,'data','other-1.json')
 });
 assert.equal(orderLaunchConfig(root,{ORDERS_PORT:'65535'}).port,65535);
 for(const value of ['','01','-1','1.2','1e3','1\n','65536','Infinity']){
  assert.throws(()=>orderLaunchConfig(root,{ORDERS_PORT:value}),{code:'CONFIG_PORT'});
 }
 for(const value of ['','../orders.json','/tmp/orders.json','.hidden.json','some/folder.json','orders.txt','orders.json\n']){
  assert.throws(()=>orderLaunchConfig(root,{ORDERS_DATA_FILE:value}),{code:'CONFIG_DATA_FILE'});
 }
});

test('order launch CLI prepares an independent committed project and distinguishes preflight phases',async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-order-launch-'));
 const directory=path.join(temporary,'exercise');
 const tool=fileURLToPath(new URL('../tools/order-launch.mjs',import.meta.url));
 const run=(action,env={})=>spawnSync(process.execPath,[tool,action,directory],{
  env:{...process.env,...env},encoding:'utf8',timeout:8500
 });
 try{
  const prepared=run('prepare');
  assert.equal(prepared.status,0,prepared.stderr);
  assert.equal(execFileSync('git',['status','--porcelain'],{cwd:directory,encoding:'utf8'}),'');
  assert.equal(execFileSync('git',['rev-list','--count','HEAD'],{cwd:directory,encoding:'utf8'}).trim(),'1');
  assert.equal(JSON.parse(run('check').stdout).port,4318);
  assert.equal(run('prepare').status,1);
  await fs.copyFile(new URL('../lib/order-launch-config.mjs',import.meta.url),path.join(directory,'config.mjs'));
  const invalid=run('check',{ORDERS_PORT:'wrong'});
  assert.equal(invalid.status,1);
  assert.deepEqual(JSON.parse(invalid.stdout),{stage:'configuration',code:'CONFIG_PORT'});
  await fs.writeFile(path.join(directory,'data','example.json'),'broken');
  const damaged=run('check',{ORDERS_PORT:'0',ORDERS_DATA_FILE:'example.json'});
  assert.equal(damaged.status,1);
  assert.deepEqual(JSON.parse(damaged.stdout),{stage:'storage',code:'DATA_JSON'});
  await fs.writeFile(path.join(directory,'data','example.json'),'[]');
  assert.deepEqual(JSON.parse(run('check',{ORDERS_PORT:'0',ORDERS_DATA_FILE:'example.json'}).stdout),
   {stage:'ready',host:'127.0.0.1',port:0});
  await Promise.all(['example','other'].map(name=>
   fs.writeFile(path.join(directory,'data',name+'.json'),JSON.stringify([{id:name}]))));
  const children=[];
  try{
   const urls=await Promise.all(['example','other'].map(async name=>{
    const child=spawn(process.execPath,[path.join(directory,'start.mjs')],{
     cwd:temporary,env:{...process.env,ORDERS_PORT:'0',ORDERS_DATA_FILE:name+'.json'},stdio:['ignore','pipe','pipe']
    });
    const closed=once(child,'close');
    children.push({child,closed});
    const [chunk]=await once(child.stdout,'data',{signal:AbortSignal.timeout(4500)});
    const {host,port,stage}=JSON.parse(chunk.toString());
    assert.equal(stage,'listening');
    return 'http://'+host+':'+port;
   }));
   assert.notEqual(...urls);
   assert.deepEqual(await Promise.all(urls.map(url=>fetch(url+'/orders').then(r=>r.json()))),[[{id:'example'}],[{id:'other'}]]);
   await fs.writeFile(path.join(directory,'data','example.json'),'[{"id":"updated"}]');
   assert.deepEqual(await fetch(urls[0]+'/orders').then(r=>r.json()),[{id:'updated'}]);
   assert.deepEqual(await fetch(urls[1]+'/health').then(r=>r.json()),{status:'ok'});
  }finally{
   for(const {child} of children)child.kill();
   await Promise.all(children.map(({closed})=>closed));
  }
 }finally{await fs.rm(temporary,{recursive:true,force:true});}
});

test('order launch Labs preserve worktree drafts and verify the submitted configuration through HTTP',async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-order-labs-'));
 const root=path.join(temporary,'exercise');
 const tool=fileURLToPath(new URL('../tools/order-launch.mjs',import.meta.url));
 const run=(action,...args)=>spawnSync(process.execPath,[tool,action,...args],{encoding:'utf8',timeout:15000});
 const read=result=>{
  assert.equal(result.status,0,result.stderr||result.stdout);
  return JSON.parse(result.stdout);
 };
 try{
  read(run('prepare',root));
  assert.deepEqual(read(run('labs')).map(item=>item.id),['config','diagnose','instances']);
  const config=read(run('lab',root,'config')).directory;
  const failed=run('verify',config);
  assert.equal(failed.status,1);
  const practice=read(run('practice',config)).exercises;
  assert.deepEqual(practice.map(item=>item.rule),JSON.parse(failed.stdout).checks.filter(item=>!item.passed).map(item=>item.rule));
  assert.ok(practice.every(item=>item.task&&item.success));
  const filename=path.join(config,'config.mjs');
  await fs.copyFile(new URL('../lib/order-launch-config.mjs',import.meta.url),filename);
  const saved=read(run('save',config));
  assert.equal(saved.saved,true);
  const draft=(await fs.readFile(filename,'utf8'))+'\n// Uncommitted learner note\n';
  await fs.writeFile(filename,draft);
  const diagnosis=read(run('lab',root,'diagnose')).directory;
  assert.equal((await fs.readFile(path.join(diagnosis,'config.mjs'),'utf8')).includes('Uncommitted'),false);
  assert.equal(read(run('verify',diagnosis)).passed,true);
  const instance=read(run('lab',root,'instances')).directory;
  const verified=read(run('verify',instance));
  assert.equal(verified.committed,true);
  assert.equal(verified.commit,saved.commit);
  assert.ok(verified.checks.some(item=>item.rule==='http-reload'&&item.passed));
  const assessment=read(run('assess',instance));
  assert.equal(assessment.mode,'assessment');
  assert.equal(run('retest',instance).status,1);
  const evidenceFile=path.join(root,'.git','devlabs-launch-evidence',assessment.id+'.json');
  await fs.writeFile(evidenceFile,JSON.stringify({...assessment,at:new Date(Date.now()-8*86400000).toISOString()}));
  const retention=read(run('retest',instance));
  assert.equal(retention.mode,'retention');
  assert.ok(retention.checks.some(item=>item.rule==='explicit-recovery'&&item.passed));
  const {records}=read(run('evidence',root));
  assert.deepEqual(records.filter(item=>item.mode==='training').map(({lab,passed})=>[lab,passed]),
   [['config',false],['diagnose',true],['instances',true]]);
  assert.deepEqual(records.filter(item=>item.mode!=='training').map(item=>item.mode),['assessment','retention']);
  const delivered=read(run('deliver',instance));
  assert.equal(delivered.commit,saved.commit);
  assert.equal(delivered.assessment,assessment.id);
  assert.deepEqual(read(run('deliver',instance)),delivered);
  const instanceFile=path.join(instance,'config.mjs');
  const wrong=(await fs.readFile(instanceFile,'utf8')).replace('overrides.port??environment[portName]','environment[portName]??overrides.port');
  await fs.writeFile(instanceFile,wrong);
  assert.equal(run('assess',instance).status,1);
  read(run('save',instance));
  assert.equal(read(run('verify',instance)).passed,true);
  const wrongAssessment=run('assess',instance);
  assert.equal(wrongAssessment.status,1);
  assert.equal(JSON.parse(wrongAssessment.stdout).checks.find(item=>item.rule==='argument-priority').passed,false);
  assert.equal(run('deliver',instance).status,1);
  assert.equal(read(run('lab',root,'config')).directory,config);
  assert.equal(await fs.readFile(filename,'utf8'),draft);
  assert.equal(read(run('verify',config)).committed,false);
 }finally{await fs.rm(temporary,{recursive:true,force:true});}
});
