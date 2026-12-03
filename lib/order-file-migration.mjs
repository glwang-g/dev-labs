import {decodeOrderFile,indexOrders} from './order-file-contract.mjs';
import {digest,issue,readSnapshot,withWriteLock,writeAtomically} from '../templates/order-file/atomic.mjs';

export {decodeOrderFile};

const backupPath=(file,revision)=>file+'.'+revision+'.bak';

export async function preview(file){
 const source=await readSnapshot(file);
 const document=decodeOrderFile(source.bytes);
 return {from:document.version,to:2,rows:document.orders.length,revision:source.revision,changed:document.version!==2};
}

async function expected(file,revision){
 const source=await readSnapshot(file);
 if(source.revision!==revision)throw issue('DATA_CHANGED','数据已变化，请重新预览。');
 return source;
}

export async function migrate(file,revision){
 return withWriteLock(file,async()=>{
  const source=await expected(file,revision);
  const document=decodeOrderFile(source.bytes);
  if(document.version===2)return {changed:false,revision};
  const backup=backupPath(file,revision);
  try{await writeAtomically(backup,source.bytes,{exclusive:true});}
  catch(error){
   if(error.code!=='EEXIST')throw error;
   if((await readSnapshot(backup)).revision!==revision)throw issue('DATA_BACKUP','已有备份与原数据不一致。');
  }
  const updated=JSON.stringify(indexOrders(document.orders),null,2)+'\n';
  await writeAtomically(file,updated,{beforeCommit:()=>expected(file,revision)});
  return {changed:true,revision:digest(updated),backup:revision};
 });
}

export async function restore(file,backupRevision,currentRevision){
 if(typeof backupRevision!=='string'||!/^[a-f0-9]{64}$/.test(backupRevision)){
  throw issue('DATA_BACKUP','备份标识无效。');
 }
 return withWriteLock(file,async()=>{
  await expected(file,currentRevision);
  const backup=await readSnapshot(backupPath(file,backupRevision)).catch(error=>{
   if(error.code==='ENOENT'||error.code==='DATA_FILE')throw issue('DATA_BACKUP','备份不存在或无法用于恢复。');
   throw error;
  });
  let version;
  if(backup.revision===backupRevision){
   try{({version}=decodeOrderFile(backup.bytes));}catch{}
  }
  if(version!==1){
   throw issue('DATA_BACKUP','备份校验失败。');
  }
  if(currentRevision===backupRevision)return {changed:false,revision:backupRevision};
  await writeAtomically(file,backup.bytes,{beforeCommit:()=>expected(file,currentRevision)});
  return {changed:true,revision:backupRevision};
 });
}
