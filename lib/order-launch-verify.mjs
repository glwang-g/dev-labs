import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {runLocalCommand} from './local-command.mjs';
import {inspectLaunchDraft} from './order-launch-workspace.mjs';

const starter=fileURLToPath(new URL('../templates/order-launch/',import.meta.url));

async function preflight(root,env={},args=[]){
 const result=await runLocalCommand(process.execPath,[path.join(root,'start.mjs'),'--check',...args],{cwd:root,env});
 try{return {exit:result.code,...JSON.parse(result.output)};}
 catch{return {exit:result.code,stage:'protocol'};}
}

async function listen(root,name,children,mode){
 const args=mode==='assessment'?['--port','0','--data-file',name]:mode==='retention'?['--data-file',name]:[];
 const child=spawn(process.execPath,[path.join(root,'start.mjs'),...args],{
  cwd:os.tmpdir(),env:{PATH:process.env.PATH,ORDERS_PORT:mode==='assessment'?'invalid':'0',
   ORDERS_DATA_FILE:mode==='training'?name:'invalid'},
  stdio:['ignore','pipe','ignore']
 });
 const closed=once(child,'close').catch(()=>[]);
 children.push({child,closed});
 const lines=createInterface({input:child.stdout});
 try{
  const [,event]=await Promise.race([
   once(lines,'line',{signal:AbortSignal.timeout(3500)}).then(([line])=>[null,JSON.parse(line)]),
   closed.then(()=>[])
  ]);
  if(event?.stage!=='listening'||event.host!=='127.0.0.1'||
     !Number.isInteger(event.port)||event.port<1||event.port>65535)throw new Error('没有收到有效的监听信息。');
  return 'http://127.0.0.1:'+event.port;
 }finally{lines.close();child.stdout.resume();}
}

async function instances(root,mode){
 const names={training:['shift-east.json','shift-west.json'],assessment:['returns-morning.json','returns-evening.json'],
  retention:['night-A.json','night-B.json']}[mode];
 const children=[];
 try{
  for(const [index,name] of names.entries()){
   await fs.writeFile(path.join(root,'data',name),JSON.stringify([{id:index}]));
  }
  const urls=await Promise.all(names.map(name=>listen(root,name,children,mode)));
  const read=async(url,route)=>{
   const result=await fetch(url+route,{signal:AbortSignal.timeout(2000)});
   if(!result.ok)throw new Error('HTTP '+result.status);
   return result.json();
  };
  const check=async expected=>{
   const orders=await Promise.all(urls.map(url=>read(url,'/orders')));
   return JSON.stringify(orders)===JSON.stringify(expected.map(id=>[{id}]));
  };
  const isolated=urls[0]!==urls[1]&&(await check([0,1]));
  await fs.writeFile(path.join(root,'data',names[0]),'[{"id":2}]');
  return [{rule:'http-instances',passed:isolated},{rule:'http-reload',passed:await check([2,1])}];
 }catch{return [{rule:'http-instances',passed:false},{rule:'http-reload',passed:false}];}
 finally{
  for(const {child} of children)child.kill('SIGKILL');
  await Promise.all(children.map(({closed})=>closed));
 }
}

export async function verifyLaunchLab(directory,options){
 return verifyLaunchLabDraft(await inspectLaunchDraft(directory),options);
}

export async function verifyLaunchLabDraft({source,lab,commit,committed},{mode='training'}={}){
 const independent=mode!=='training';
 if(independent&&(lab!=='instances'||!committed))throw new Error('请先保存多实例 Lab 的配置，再开始独立考核。');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-launch-'));
 try{
  await fs.mkdir(path.join(root,'data'));
  for(const file of ['start.mjs','store.mjs'])await fs.copyFile(path.join(starter,file),path.join(root,file));
  await fs.writeFile(path.join(root,'config.mjs'),source);
  const defaults=await preflight(root);
  const override=await preflight(root,{ORDERS_PORT:'0',ORDERS_DATA_FILE:'other.json'});
  const port=await preflight(root,{ORDERS_PORT:'no'});
  const filename=await preflight(root,{ORDERS_DATA_FILE:'../wrong.json'});
  const checks=[
   {rule:'default-port',passed:defaults.stage==='ready'&&defaults.exit===0&&defaults.port===4318},
   {rule:'port-override',passed:override.stage==='ready'&&override.exit===0&&override.port===0},
   {rule:'invalid-port',passed:port.stage==='configuration'&&port.exit===1&&port.code==='CONFIG_PORT'},
   {rule:'invalid-file',passed:filename.stage==='configuration'&&filename.exit===1&&filename.code==='CONFIG_DATA_FILE'}
  ];
  if(lab!=='config'){
   await fs.writeFile(path.join(root,'data','orders.json'),'broken');
   const broken=await preflight(root);
   const invalidFirst=await preflight(root,{ORDERS_PORT:'no'});
   const custom=await preflight(root,{ORDERS_DATA_FILE:'other.json'});
   checks.push({rule:'storage-phase',passed:broken.stage==='storage'&&broken.exit===1&&broken.code==='DATA_JSON'},
    {rule:'configuration-before-storage',passed:invalidFirst.stage==='configuration'&&invalidFirst.code==='CONFIG_PORT'},
    {rule:'file-override',passed:custom.stage==='ready'&&custom.exit===0});
  }
  if(lab==='instances')checks.push(...await instances(root,mode));
  if(mode==='assessment'){
   const valid=await preflight(root,{ORDERS_PORT:'bad',ORDERS_DATA_FILE:'bad'},['--port','4327','--data-file','returns.json']);
   const invalid=await preflight(root,{ORDERS_PORT:'0'},['--port','-2']);
   checks.push({rule:'argument-priority',passed:valid.exit===0&&valid.stage==='ready'&&valid.port===4327},
    {rule:'reject-invalid-argument',passed:invalid.exit===1&&invalid.code==='CONFIG_PORT'});
  }
  if(mode==='retention'){
   await fs.writeFile(path.join(root,'data','broken-default.json'),'broken');
   const recovered=await preflight(root,{ORDERS_DATA_FILE:'broken-default.json',ORDERS_PORT:'12.5'},
    ['--port','0','--data-file','valid-recovery.json']);
   const rejected=await preflight(root,{ORDERS_DATA_FILE:'broken-default.json'},['--port','0']);
   checks.push({rule:'explicit-recovery',passed:recovered.exit===0&&recovered.stage==='ready'&&recovered.port===0},
    {rule:'unchanged-storage-error',passed:rejected.exit===1&&rejected.stage==='storage'&&rejected.code==='DATA_JSON'});
  }
  return {lab,mode,commit,committed,revision:createHash('sha256').update(source).digest('hex'),
   passed:checks.every(check=>check.passed),checks};
 }finally{await fs.rm(root,{recursive:true,force:true});}
}
