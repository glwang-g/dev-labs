import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {isDeepStrictEqual} from 'node:util';
import {runLocalCommand} from './local-command.mjs';
import {orderTraceStarter,orderTraceWorkspace} from './order-trace-workspace.mjs';

const eventFields=['at','durationMs','id','method','outcome','route','status'];
const identifier=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export async function verifyOrderTrace(directory,options){
 return verifyOrderTraceDraft(await orderTraceWorkspace.inspectDraft(directory),options);
}

export async function verifyOrderTraceDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='lookup'||!draft.committed)){
  throw new Error('请保存日志定位 Lab 后再进行独立考核。');
 }
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-trace-'));
 const file=path.join(root,'data','orders.json');
 const tag={training:'private-client',assessment:'other-assessment-customer',retention:'test-recovery-customer'}[mode];
 const order={id:1,customer:tag,amount:7,status:'paid'};
 const orders=[order,{id:2,customer:'other',amount:3,status:'cancelled'}];
 const records=[];
 const requests=[];
 const check=(rule,passes)=>records.push({rule,passed:Boolean(passes)});
 let child,closed,lines,port;
 async function stop(){
  lines?.close();
  child?.kill('SIGKILL');
  await closed;
 }
 async function start(){
  child=spawn(process.execPath,['start.mjs'],{cwd:root,env:{PATH:process.env.PATH,ORDERS_PORT:'0'},
   stdio:['ignore','pipe','ignore']});
  closed=once(child,'close').catch(()=>[]);
  lines=createInterface({input:child.stdout});
  try{
   const [line]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(3500)}),closed.then(()=>[])]);
   ({port}=JSON.parse(line??'{}'));
   return Number.isInteger(port)&&port>0&&port<=65535;
  }catch{return false;}
 }
 async function query(route,expectedRoute,status,outcome,method='GET'){
  const response=await fetch('http://127.0.0.1:'+port+route,{
   method,headers:{'x-request-id':'client-tracking-value'},signal:AbortSignal.timeout(2500),redirect:'manual'
  });
  const id=response.headers.get('x-request-id');
  requests.push({id,route:expectedRoute,status,outcome,method});
  return {id,status:response.status,body:await response.json()};
 }
 async function report(...args){
  const result=await runLocalCommand(process.execPath,['start.mjs',...args],{cwd:root,timeout:3000});
  if(result.code===0)try{return JSON.parse(result.output);}catch{}
  return undefined;
 }
 async function logs(){
  const entries=await report('logs');
  return Array.isArray(entries)?entries:[];
 }
 const finish=()=>({mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
  revision:createHash('sha256').update(draft.source).digest('hex'),
  passed:records.every(item=>item.passed),checks:records});
 try{
  await fs.mkdir(path.dirname(file));
  for(const name of ['start.mjs','journal.mjs'])await fs.copyFile(path.join(orderTraceStarter,name),path.join(root,name));
  await fs.writeFile(path.join(root,'diagnostics.mjs'),draft.source);
  await fs.writeFile(file,JSON.stringify(orders));
  const active=await start();
  check('service-start',active);
  if(!active)return finish();
  const list=await query('/orders?customer='+tag,'/orders',200,'ok');
  const summary=await query('/summary','/summary',200,'ok');
  await query('/missing/'+tag,'unmatched',404,'client');
  await query('/summary','/summary',405,'client','POST');
  check('http-business',list.status===200&&isDeepStrictEqual(list.body,[order])&&summary.status===200&&summary.body.total===7);
  let entries=await logs();
  const ids=requests.map(item=>item.id);
  check('trace-id',new Set(ids).size===ids.length&&ids.every(id=>identifier.test(id))&&
   isDeepStrictEqual(entries.map(row=>row?.id),ids));
  check('trace-fields',entries.length===ids.length&&entries.every(row=>row&&
   isDeepStrictEqual(Object.keys(row).sort(),eventFields)&&Number.isFinite(Date.parse(row.at))&&
   Number.isInteger(row.durationMs)&&row.durationMs>=0)&&!JSON.stringify(entries).includes(tag));
  const outcomes=()=>requests.slice(-entries.length).every(item=>entries.some(row=>row&&row.id===item.id&&
   row.route===item.route&&row.status===item.status&&row.outcome===item.outcome&&row.method===item.method));
  if(draft.lab==='events'){
   check('trace-outcomes',entries.length===requests.length&&outcomes());
   return finish();
  }
  await fs.writeFile(file,'not json');
  const health=await query('/health','/health',200,'ok');
  const broken=await query('/ready','/ready',503,'storage');
  await query('/summary','/summary',500,'storage');
  check('health-versus-ready',health.status===200&&health.body.status==='alive'&&broken.status===503&&broken.body.status==='not-ready');
  if(mode==='assessment'){
   await fs.writeFile(file,JSON.stringify([{status:'paid',amount:'7'}]));
   const malformed=await query('/ready','/ready',503,'storage');
   check('invalid-order-record',malformed.status===503&&malformed.body.status==='not-ready');
  }
  if(mode==='retention'){
   await fs.unlink(file);
   await fs.mkdir(file);
   const blocked=await query('/ready','/ready',503,'storage');
   check('storage-path-error',blocked.status===503&&blocked.body.status==='not-ready');
   await fs.rmdir(file);
  }
  await fs.writeFile(file,JSON.stringify(orders));
  const ready=await query('/ready','/ready',200,'ok');
  const recovered=await query('/orders','/orders',200,'ok');
  check('readiness-recovery',ready.status===200&&ready.body.status==='ready'&&
   recovered.status===200&&isDeepStrictEqual(recovered.body,[order]));
  entries=await logs();
  check('trace-outcomes',entries.length===requests.length&&outcomes());
  if(draft.lab!=='lookup')return finish();

  for(let i=0;i<21;i++)await query('/health','/health',200,'ok');
  await fs.unlink(file);
  const failed=await query('/ready','/ready',503,'storage');
  entries=await logs();
  const latest=requests.slice(-20).map(item=>item.id);
  check('retention-limit',isDeepStrictEqual(entries.map(row=>row?.id),latest));
  const found=await report('trace',failed.id||'missing-id');
  const expired=await report('trace',ids[0]||'missing-id');
  check('lookup-trace',found?.id===failed.id&&found.outcome==='storage'&&expired===null);
  await stop();
  const restarted=await start();
  if(restarted){
   await query('/health','/health',200,'ok');
   entries=await logs();
  }
  check('restart-journal',restarted&&isDeepStrictEqual(entries.map(row=>row?.id),requests.slice(-20).map(item=>item.id)));
  return finish();
 }finally{
  await stop();
  await fs.rm(root,{recursive:true,force:true});
 }
}
