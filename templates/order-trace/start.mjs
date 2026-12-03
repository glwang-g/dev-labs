import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {completeTrace,readiness,retainEvents,findEvent} from './diagnostics.mjs';
import {createJournal,readEvents} from './journal.mjs';

const directory=new URL('./data/',import.meta.url);
const ordersFile=new URL('orders.json',directory);
const journalFile=fileURLToPath(new URL('traces.json',directory));
const [action,id,...extra]=process.argv.slice(2);
const storageIssue=code=>Object.assign(new Error('Storage unavailable'),{code});

async function loadOrders(){
 let input;
 try{input=await readFile(ordersFile,'utf8');}
 catch(error){throw storageIssue(error.code==='ENOENT'?'DATA_MISSING':'DATA_READ');}
 let orders;
 try{orders=JSON.parse(input);}catch{throw storageIssue('DATA_JSON');}
 if(!Array.isArray(orders)||orders.some(order=>!order||typeof order!=='object'||
   !['paid','cancelled'].includes(order.status)||!Number.isSafeInteger(order.amount)||order.amount<0)){
  throw storageIssue('DATA_RECORD');
 }
 return orders;
}

if(action){
 if(extra.length||action==='logs'&&id!==undefined||action==='trace'&&!id||!['logs','trace'].includes(action)){
  throw new Error('用法：node start.mjs logs | node start.mjs trace 请求标识');
 }
 const events=await readEvents(journalFile);
 console.log(JSON.stringify(action==='logs'?events:findEvent(events,id)));
}else{
 await mkdir(directory,{recursive:true});
 const append=createJournal(journalFile,retainEvents);
 async function respond(req,pathname){
  if(req.method!=='GET')return {status:405,body:{error:'method'}};
  if(pathname==='/health')return {status:200,body:{status:'alive'}};
  if(pathname==='/ready')return readiness(loadOrders);
  if(!['/orders','/summary'].includes(pathname))return {status:404,body:{error:'route'}};
  const paid=(await loadOrders()).filter(order=>order.status==='paid');
  if(pathname==='/orders')return {status:200,body:paid};
  return {status:200,body:{total:paid.reduce((total,order)=>total+order.amount,0)}};
 }
 const server=createServer(async (req,res)=>{
  const trace={id:randomUUID(),at:new Date().toISOString(),started:performance.now()};
  let pathname;
  let result;
  try{
   pathname=new URL(req.url,'http://127.0.0.1').pathname;
   result=await respond(req,pathname);
  }catch(error){result={status:500,body:{error:'unavailable'},error:error.code};}
  try{await append(completeTrace(trace,{method:req.method,pathname,status:result.status,error:result.error}));}
  catch{process.stderr.write('TRACE_WRITE_FAILED\n');}
  res.writeHead(result.status,{'content-type':'application/json; charset=utf-8','x-request-id':trace.id});
  res.end(JSON.stringify(result.body));
 });
 const port=process.env.ORDERS_PORT??'4318';
 if(!/^\d{1,5}$/.test(port)||Number(port)>65535)throw new Error('Invalid ORDERS_PORT');
 server.listen(Number(port),'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port})));
}
