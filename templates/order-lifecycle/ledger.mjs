import {randomUUID} from 'node:crypto';
import {readFile,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';

function validOrder(order){
 const current=order?.current;
 return typeof order?.id==='string'&&/^[a-z0-9-]{1,60}$/.test(order.id)&&
  ['pending','paid','cancelled','refunded'].includes(current?.status)&&
  Number.isSafeInteger(current.version)&&current.version>=0&&Array.isArray(order.events)&&
  order.events.length===current.version;
}

function validate(ledger){
 if(ledger?.version!==1||!Array.isArray(ledger.orders)||!ledger.orders.every(validOrder)||
    new Set(ledger.orders.map(order=>order.id)).size!==ledger.orders.length){
  throw new Error('Invalid lifecycle ledger');
 }
 return ledger;
}

export async function readLedger(file){
 let input;
 try{input=await readFile(file,'utf8');}
 catch(error){
  if(error.code==='ENOENT')return {version:1,orders:['order-1','order-2'].map(id=>({
   id,current:{status:'pending',version:0},events:[]
  }))};
  throw error;
 }
 return validate(JSON.parse(input));
}

export async function saveLedger(file,ledger){
 const payload=JSON.stringify(validate(ledger));
 const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
 try{
  await writeFile(temporary,payload,{flag:'wx'});
  await rename(temporary,file);
 }finally{await rm(temporary,{force:true});}
}
