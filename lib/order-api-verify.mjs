import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createInterface} from 'node:readline';
import {matchOrderApiContract,orderApiContract} from './order-api-contract.mjs';
import {orderApiStarter,orderApiWorkspace} from './order-api-workspace.mjs';

function scenarios(mode){
 const customer={training:'Ada',assessment:'Mei Lin',retention:'周 + 吴'}[mode];
 const step=mode==='retention'?2:1;
 const order=(id,person,status='paid')=>({id,customer:person,status,amount:id*3});
 const orders=[order(1,customer),order(2,'other'),order(3,customer,'cancelled'),
  order(4,customer),order(5,'other'),order(6,customer)];
 return {orders,customer,step};
}

async function observe(source,mode,lab){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-api-'));
 let child,closed,lines;
 try{
  await fs.mkdir(path.join(root,'data'));
  const file=path.join(root,'data','orders.json');
  const {orders,customer,step}=scenarios(mode);
  await fs.writeFile(file,JSON.stringify(orders));
  await fs.copyFile(path.join(orderApiStarter,'start.mjs'),path.join(root,'start.mjs'));
  await fs.writeFile(path.join(root,'app.mjs'),source);
  child=spawn(process.execPath,[path.join(root,'start.mjs')],{
   cwd:os.tmpdir(),env:{PATH:process.env.PATH,ORDERS_PORT:'0'},stdio:['ignore','pipe','ignore']
  });
  closed=once(child,'close').catch(()=>[]);
  lines=createInterface({input:child.stdout});
  let port;
  try{
   const [line]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(3500)}),closed.then(()=>[])]);
   ({port}=JSON.parse(line??'{}'));
  }catch{}
  if(!Number.isInteger(port)||port<1||port>65535)return {checks:[{rule:'service-start',passed:false}],observations:[]};
  const suite=orderApiContract(orders,{customer,step}).filter(item=>{
   if(lab==='baseline')return item.rule.startsWith('legacy-');
   if(lab==='pagination')return !['page-filter-first','page-no-customer'].includes(item.rule);
   return true;
  });
  const actual={};
  async function send(item){
   let response;
   try{response=await fetch('http://127.0.0.1:'+port+item.url,{
    method:item.method,signal:AbortSignal.timeout(2000),redirect:'manual'
   });}catch{return;}
   let body;
   try{body=await response.json();}catch{}
   actual[item.rule]={status:response.status,body};
  }
  for(const item of suite)await send(item);
  if(lab==='migration'){
   const updated=[...orders,{id:20,customer,status:'paid',amount:3}];
   await fs.writeFile(file,JSON.stringify(updated));
   const changed=orderApiContract(updated,{customer,step}).find(item=>item.rule==='legacy-summary');
   const changedPage=orderApiContract(updated,{customer,step}).find(item=>item.rule==='page-default');
   for(const item of [{...changed,rule:'read-updated-summary'},{...changedPage,rule:'read-updated-page'}]){
    suite.push(item);
    await send(item);
   }
  }
  return {checks:matchOrderApiContract(suite,actual),observations:suite.map(item=>({
   rule:item.rule,method:item.method,url:item.url,expected:{status:item.status,body:item.body},actual:actual[item.rule]
  }))};
 }finally{
  lines?.close();
  child?.kill('SIGKILL');
  await closed;
  await fs.rm(root,{recursive:true,force:true});
 }
}

export async function verifyOrderApi(directory,options){
 return verifyOrderApiDraft(await orderApiWorkspace.inspectDraft(directory),options);
}

export async function verifyOrderApiDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='migration'||!draft.committed)){
  throw new Error('请保存迁移 Lab 后再进行独立考核。');
 }
 const result=await observe(draft.source,mode,draft.lab);
 return {mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,
  revision:createHash('sha256').update(draft.source).digest('hex'),
  passed:result.checks.every(check=>check.passed),checks:result.checks,
  ...(mode==='training'?{observations:result.observations}:{})};
}

export async function inspectOrderApiBaseline(directory){
 const {baseline,source}=await orderApiWorkspace.baselineSource(directory);
 return {mode:'baseline',commit:baseline,...await observe(source,'training','baseline')};
}
