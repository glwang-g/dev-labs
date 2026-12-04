import http from 'node:http';
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import baseline from './reference.cjs';

const skuPattern=/^[a-z][a-z0-9-]*$/;
const initial=JSON.parse(await fs.readFile(new URL('./data/orders.json',import.meta.url),'utf8')
 .catch(error=>{if(error.code==='ENOENT')return '{"paper":5,"tape":3}';throw error;}));
if(!Object.entries(initial).every(([sku,quantity])=>skuPattern.test(sku)&&Number.isSafeInteger(quantity)&&quantity>=0)){
 throw new Error('Invalid initial stock');
}
const binary=process.platform==='win32'?'inventory-rust.exe':'inventory-rust';
const child=spawn(fileURLToPath(new URL('./target/debug/'+binary,import.meta.url)),[],{stdio:['pipe','pipe','inherit']});
const output=createInterface({input:child.stdout});
let pending,stopped=false,tail=Promise.resolve();
function stop(){
 stopped=true;
 pending?.reject(new Error('Inventory process stopped'));
}
child.on('error',stop);
child.stdin.on('error',stop);
output.on('close',stop);
output.on('line',line=>pending?.resolve(line));
function command(line){
 const job=tail.then(()=>new Promise((resolve,reject)=>{
  if(stopped)return reject(new Error('Inventory process unavailable'));
  const timer=setTimeout(()=>{child.kill();stop();},2000);
  pending={
   resolve:value=>{clearTimeout(timer);pending=null;resolve(value);},
   reject:error=>{clearTimeout(timer);pending=null;reject(error);}
  };
  child.stdin.write(line+'\n');
 }));
 tail=job.catch(()=>{});
 return job;
}
const encode=entries=>entries.map(([sku,n])=>sku+':'+n).join(' ');
if(await command('INIT '+encode(Object.entries(initial)))!=='200')throw new Error('Inventory initialization failed');
const rust={
 reserve:async(id,lines)=>Number(await command('RESERVE '+id+' '+encode(lines.map(({sku,quantity})=>[sku,quantity])))),
 release:async id=>Number(await command('RELEASE '+id)),
 snapshot:async()=>Object.fromEntries((await command('STOCK')).split(' ').filter(Boolean).map(pair=>{
  const [sku,n]=pair.split(':');
  if(!skuPattern.test(sku)||!Number.isSafeInteger(Number(n)))throw new Error('Inventory response invalid');
  return [sku,Number(n)];
 }))
};
const js=baseline.createInventory(initial);

const server=http.createServer(async(req,res)=>{
 const send=(status,body={})=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
 const reference=req.url.startsWith('/reference/');
 const url=reference?req.url.slice('/reference'.length):req.url;
 const inventory=reference?js:rust;
 try{
  if(url==='/stock'&&req.method==='GET')return send(200,await inventory.snapshot());
  const match=/^\/reservations\/([a-zA-Z0-9-]+)$/.exec(url);
  if(!match)return send(404);
  const [,id]=match;
  if(req.method==='DELETE')return send(await inventory.release(id));
  if(req.method!=='POST')return send(405);
  let lines;
  try{
   let raw='';
   for await(const chunk of req){
    raw+=chunk;
    if(raw.length>10000)return send(413);
   }
   lines=JSON.parse(raw);
  }catch{return send(400);}
  if(!Array.isArray(lines)||!lines.length||lines.some(line=>!line||typeof line.sku!=='string'||
    !skuPattern.test(line.sku)||!Number.isSafeInteger(line.quantity)||line.quantity<=0)||
    new Set(lines.map(({sku})=>sku)).size!==lines.length)return send(400);
  return send(await inventory.reserve(id,lines));
 }catch{return send(503);}
});
server.listen(Number(process.env.ORDERS_PORT??4318),'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port})));
