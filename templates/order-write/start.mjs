import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {readLedger,saveLedger} from './ledger.mjs';
import {createOrderSubmit} from './submission.mjs';

const file=fileURLToPath(new URL('./data/orders.json',import.meta.url));
const submit=createOrderSubmit({read:()=>readLedger(file),save:ledger=>saveLedger(file,ledger)});

function respond(response,status,body,headers={}){
 response.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});
 response.end(JSON.stringify(body));
}

async function parseBody(request){
 const chunks=[];
 let size=0;
 for await(const chunk of request){
  size+=chunk.length;
  if(size<=8192)chunks.push(chunk);
 }
 if(size>8192)return {status:413,error:'BODY_TOO_LARGE'};
 try{
  return {body:JSON.parse(Buffer.concat(chunks).toString('utf8'))};
 }catch{
  return {status:400,error:'INVALID_JSON'};
 }
}

const server=createServer(async(request,response)=>{
 try{
  if(request.url!=='/orders')return respond(response,404,{error:'NOT_FOUND'});
  if(request.method==='GET'){
   const {orders}=await readLedger(file);
   return respond(response,200,{orders});
  }
  if(request.method!=='POST'){
   return respond(response,405,{error:'METHOD_NOT_ALLOWED'},{Allow:'GET, POST'});
  }
  const parsed=await parseBody(request);
  if(parsed.error)return respond(response,parsed.status,{error:parsed.error});
  const result=await submit(request.headers['idempotency-key'],parsed.body);
  const headers=result.status===201?{'Idempotency-Replayed':String(result.replayed)}:{};
  return respond(response,result.status,result.body,headers);
 }catch{
  if(!response.destroyed)respond(response,503,{error:'ORDER_STORAGE_UNAVAILABLE'});
 }
});
server.listen(Number(process.env.ORDERS_PORT??4318),'127.0.0.1',()=>{
 console.log(JSON.stringify({port:server.address().port}));
});
