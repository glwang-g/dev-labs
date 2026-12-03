import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {orderWriteStarter} from './order-write-workspace.mjs';

export async function withOrderWriteRuntime(source,exercise,{reference}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-write-'));
 const file=path.join(root,'data','orders.json');
 let child,closed,port;
 async function stop(){
  child?.kill('SIGKILL');
  await closed;
  child=null;
  closed=null;
  port=undefined;
 }
 async function start(){
  await stop();
  child=spawn(process.execPath,['start.mjs'],{cwd:root,env:{PATH:process.env.PATH,ORDERS_PORT:'0'},
   stdio:['ignore','pipe','ignore']});
  closed=once(child,'close').catch(()=>[]);
  const lines=createInterface({input:child.stdout});
  try{
   const [line]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(3500)}),closed.then(()=>[])]);
   ({port}=JSON.parse(line??'{}'));
   return Number.isInteger(port)&&port>0&&port<=65535;
  }catch{return false;}finally{lines.close();}
 }
 async function query(key,payload){
  const options={signal:AbortSignal.timeout(2500),redirect:'error'};
  if(payload!==undefined){
   options.method='POST';
   if(key!==null)options.headers={'Idempotency-Key':key};
   options.body=JSON.stringify(payload);
  }
  const response=await fetch('http://127.0.0.1:'+port+'/orders',options);
  return {status:response.status,body:await response.json(),replayed:response.headers.get('idempotency-replayed')};
 }
 try{
  await fs.mkdir(path.dirname(file));
  for(const name of ['start.mjs','ledger.mjs'])await fs.copyFile(path.join(orderWriteStarter,name),path.join(root,name));
  await fs.writeFile(path.join(root,'submission.mjs'),source);
  if(reference)await fs.writeFile(path.join(root,'reference.mjs'),reference);
  return await exercise({file,start,stop,query});
 }finally{
  await stop();
  await fs.rm(root,{recursive:true,force:true});
 }
}
