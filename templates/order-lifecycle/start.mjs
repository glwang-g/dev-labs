import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {readLedger,saveLedger} from './ledger.mjs';
import {changeOrderStatus,rebuildOrderLifecycle} from './lifecycle.mjs';

const file=fileURLToPath(new URL('./data/orders.json',import.meta.url));
let writes=Promise.resolve();

function respond(response,status,body){
 response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
 response.end(JSON.stringify(body));
}

async function readCommand(request){
 const chunks=[];
 let size=0;
 for await(const chunk of request){
  size+=chunk.length;
  if(size<=4096)chunks.push(chunk);
 }
 if(size>4096)return {status:413,error:'BODY_TOO_LARGE'};
 try{return {command:JSON.parse(Buffer.concat(chunks).toString('utf8'))};}
 catch{return {status:400,error:'INVALID_JSON'};}
}

function submit(id,command){
 const operation=writes.then(async()=>{
  const ledger=await readLedger(file);
  const index=ledger.orders.findIndex(order=>order.id===id);
  if(index<0)return {status:404,error:'ORDER_NOT_FOUND'};
  const order=ledger.orders[index];
  const result=changeOrderStatus(order.current,command);
  if(result.status===200){
   ledger.orders[index]={...order,current:result.current,events:[...order.events,result.event]};
   await saveLedger(file,ledger);
  }
  return result;
 });
 writes=operation.catch(()=>{});
 return operation;
}

const server=createServer(async(request,response)=>{
 try{
  const match=/^\/orders\/([a-z0-9-]{1,60})(?:\/(transition|history))?$/.exec(request.url);
  if(!match)return respond(response,404,{error:'NOT_FOUND'});
  const [,id,endpoint]=match;
  if(request.method!==(endpoint==='transition'?'POST':'GET')){
   return respond(response,405,{error:'METHOD_NOT_ALLOWED'});
  }
  if(endpoint==='transition'){
   const parsed=await readCommand(request);
   if(parsed.error)return respond(response,parsed.status,{error:parsed.error});
   const {status,...result}=await submit(id,parsed.command);
   return respond(response,status,result);
  }
  const {orders}=await readLedger(file);
  const order=orders.find(item=>item.id===id);
  if(!order)return respond(response,404,{error:'ORDER_NOT_FOUND'});
  if(endpoint!=='history')return respond(response,200,{id,...order.current});
  let rebuilt;
  try{rebuilt=rebuildOrderLifecycle(order.events);}catch{}
  if(!isDeepStrictEqual(rebuilt,order.current))return respond(response,503,{error:'AUDIT_INCONSISTENT'});
  return respond(response,200,{id,current:rebuilt,events:order.events});
 }catch{
  if(!response.destroyed)respond(response,503,{error:'ORDER_STORAGE_UNAVAILABLE'});
 }
});

server.listen(Number(process.env.ORDERS_PORT??4318),'127.0.0.1',()=>{
 console.log(JSON.stringify({port:server.address().port}));
});
