import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {runLocalCommand} from './local-command.mjs';
import {practiceRuntimeDiagnostic} from './practice-runtime-diagnostic.mjs';

export async function withLocalHttpExercise({starter,files,sourceFile,source,extras={}},exercise){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-verify-http-'));
 const file=path.join(root,'data','orders.json');
 let child,closed,port,runtimeDiagnostic=null;
 function mark(reason){
  runtimeDiagnostic??=practiceRuntimeDiagnostic(reason);
 }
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
   if(line===undefined){
    const result=await runLocalCommand(process.execPath,['--check',sourceFile],{cwd:root,timeout:2500});
    mark(result.code===1&&/^SyntaxError:/m.test(result.output)?'submission-syntax':'service-start-exit');
    return false;
   }
   try{({port}=JSON.parse(line));}catch{}
   if(Number.isInteger(port)&&port>0&&port<=65535)return true;
   mark('service-ready-invalid');
   return false;
  }catch(error){
   mark(error.name==='AbortError'?'service-start-timeout':'service-start-exit');
   return false;
  }finally{lines.close();}
 }
 async function query(route,options){
  const signal=AbortSignal.timeout(2500);
  try{
   const response=await fetch('http://127.0.0.1:'+port+route,{
    ...options,signal,redirect:'error'
   });
   return {status:response.status,body:await response.json(),headers:response.headers};
  }catch(error){
   mark(signal.aborted?'http-timeout':error instanceof SyntaxError?'http-invalid-json':'http-unavailable');
   throw error;
  }
 }
 try{
  await fs.mkdir(path.dirname(file));
  for(const name of files)await fs.copyFile(path.join(starter,name),path.join(root,name));
  await fs.writeFile(path.join(root,sourceFile),source);
  for(const [name,content] of Object.entries(extras))await fs.writeFile(path.join(root,name),content);
  return await exercise({file,start,stop,query,diagnostic:()=>runtimeDiagnostic});
 }finally{
  await stop();
  await fs.rm(root,{recursive:true,force:true});
 }
}
