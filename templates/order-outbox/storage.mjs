import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const directory=fileURLToPath(new URL('./data/',import.meta.url));

export async function readState(name,fallback){
 const raw=await readFile(path.join(directory,name+'.json'),'utf8').catch(error=>{
  if(error.code==='ENOENT')return null;
  throw error;
 });
 return raw===null?fallback():JSON.parse(raw);
}

export async function saveState(name,value){
 await mkdir(directory,{recursive:true});
 const temporary=path.join(directory,'.'+name+'.'+randomUUID()+'.tmp');
 try{
  await writeFile(temporary,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});
  await rename(temporary,path.join(directory,name+'.json'));
 }finally{await rm(temporary,{force:true});}
}
