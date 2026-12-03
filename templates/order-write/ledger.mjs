import {randomUUID} from 'node:crypto';
import {readFile,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';

function isOrder(order,index){
 return order?.id===`order-${index+1}`&&typeof order.customer==='string'&&
  order.customer.trim()===order.customer&&order.customer.length>0&&order.customer.length<=100&&
  Number.isSafeInteger(order.amount)&&order.amount>=0&&Object.keys(order).length===3;
}

function validateLedger(ledger){
 if(ledger?.version!==1||!Array.isArray(ledger.orders)||!Array.isArray(ledger.receipts)||
    ledger.orders.length!==ledger.receipts.length||Object.keys(ledger).length!==3||
    !ledger.orders.every(isOrder)||!ledger.receipts.every((receipt,index)=>
     typeof receipt?.key==='string'&&/^[A-Za-z0-9._-]{1,80}$/.test(receipt.key)&&
     receipt.index===index&&Object.keys(receipt).length===2)||
    new Set(ledger.receipts.map(receipt=>receipt.key)).size!==ledger.receipts.length){
  throw new Error('Ledger has invalid orders or receipts');
 }
 return ledger;
}

export async function readLedger(file){
 let input;
 try{
  input=await readFile(file,'utf8');
 }catch(error){
  if(error.code==='ENOENT')return {version:1,orders:[],receipts:[]};
  throw error;
 }
 return validateLedger(JSON.parse(input));
}

export async function saveLedger(file,ledger){
 const payload=JSON.stringify(validateLedger(ledger));
 const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
 try{
  await writeFile(temporary,payload,{flag:'wx'});
  await rename(temporary,file);
 }finally{
  await rm(temporary,{force:true});
 }
}
