import {createHash,randomUUID} from 'node:crypto';
import {readFile,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';

const fixtures={
 orders:{version:1,orders:[{id:'order-1',amount:10,status:'paid'},{id:'order-2',amount:5,status:'cancelled'}]},
 payments:{version:1,payments:[{id:'provider-1',orderId:'order-1',amount:9}]}
};

async function load(file,fallback,limit=512000){
 const buffer=await readFile(file).catch(error=>{
  if(error.code==='ENOENT')return fallback;
  throw error;
 });
 if(buffer===null)return null;
 if(buffer.length>limit)throw new Error('Snapshot too large');
 return {value:JSON.parse(buffer.toString('utf8')),sha256:createHash('sha256').update(buffer).digest('hex')};
}

export async function snapshots(directory){
 const [orders,payments]=await Promise.all(Object.entries(fixtures).map(([name,value])=>
  load(path.join(directory,name+'.json'),Buffer.from(JSON.stringify(value)))));
 return {orders:orders.value,payments:payments.value,
  source:{orders:orders.sha256,payments:payments.sha256}};
}

export async function previousReport(directory){
 return (await load(path.join(directory,'report.json'),null,2*1024*1024))?.value??null;
}

export async function saveReport(directory,receipt){
 const temporary=path.join(directory,'.report.'+randomUUID()+'.tmp');
 try{
  await writeFile(temporary,JSON.stringify(receipt),{flag:'wx',mode:0o600});
  await rename(temporary,path.join(directory,'report.json'));
 }finally{await rm(temporary,{force:true});}
}
