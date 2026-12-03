import {readFile,rename,writeFile,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

export async function readEvents(destination){
 try{return JSON.parse(await readFile(destination,'utf8'));}
 catch(error){if(error.code==='ENOENT')return [];throw error;}
}

export function createJournal(destination,retainEvents){
 let pending=Promise.resolve();
 return function append(event){
  if(event===null)return Promise.resolve();
  const task=pending.then(async()=>{
   const snapshot=retainEvents(await readEvents(destination),event);
   const temporary=destination+'.'+randomUUID()+'.tmp';
   try{
    await writeFile(temporary,JSON.stringify(snapshot)+'\n',{flag:'wx',mode:0o600});
    await rename(temporary,destination);
   }finally{await rm(temporary,{force:true});}
  });
  pending=task.catch(()=>{});
  return task;
 };
}
