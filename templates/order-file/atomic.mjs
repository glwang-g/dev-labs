import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function issue(code,message){return Object.assign(new Error(message),{code});}

export async function readSnapshot(file){
 const info=await fs.lstat(file);
 if(!info.isFile())throw issue('DATA_FILE','数据源必须是普通文件。');
 const bytes=await fs.readFile(file);
 return {bytes,revision:digest(bytes)};
}

export async function withWriteLock(file,work){
 const name=file+'.migration-lock';
 const lock=await fs.open(name,'wx',0o600).catch(error=>{
  if(error.code==='EEXIST')throw issue('DATA_BUSY','该数据文件已有迁移操作。');
  throw error;
 });
 try{return await work();}
 finally{
  await lock.close();
  await fs.unlink(name);
 }
}

export async function writeAtomically(target,bytes,{exclusive=false,beforeCommit}={}){
 const pending=path.join(path.dirname(target),'.'+path.basename(target)+'.'+randomUUID()+'.tmp');
 try{
  const file=await fs.open(pending,'wx',0o600);
  try{await file.writeFile(bytes);await file.sync();}
  finally{await file.close();}
  await beforeCommit?.();
  if(exclusive)await fs.link(pending,target);
  else await fs.rename(pending,target);
 }finally{await fs.rm(pending,{force:true});}
}
