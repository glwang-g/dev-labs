import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {readLedger,saveLedger} from './ledger.mjs';
import {commitOrderBatch,previewOrderBatch} from './batch.mjs';

const file=fileURLToPath(new URL('./data/orders.json',import.meta.url));
let writes=Promise.resolve();

function respond(response,status,body){
 response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
 response.end(JSON.stringify(body));
}

async function parseBody(request){
 const chunks=[];
 let bytes=0;
 for await(const chunk of request){
  bytes+=chunk.length;
  if(bytes<=12000)chunks.push(chunk);
 }
 if(bytes>12000)return {error:'BODY_TOO_LARGE',status:413};
 try{return {body:JSON.parse(Buffer.concat(chunks).toString('utf8'))};}
 catch{return {error:'INVALID_JSON',status:400};}
}

function submit(commands,token){
 const operation=writes.then(async()=>{
  const result=commitOrderBatch(await readLedger(file),commands,token);
  if(result.status===200)await saveLedger(file,result.ledger);
  return result;
 });
 writes=operation.catch(()=>{});
 return operation;
}

const server=createServer(async(request,response)=>{
 try{
  const order=/^\/orders\/([a-z0-9-]{1,60})$/.exec(request.url);
  if(order){
   if(request.method!=='GET')return respond(response,405,{error:'METHOD_NOT_ALLOWED'});
   const {orders}=await readLedger(file);
   const result=orders.find(item=>item.id===order[1]);
   return result?respond(response,200,result):respond(response,404,{error:'ORDER_NOT_FOUND'});
  }
  const preview=request.url==='/batches/preview';
  if(!preview&&request.url!=='/batches/commit')return respond(response,404,{error:'NOT_FOUND'});
  if(request.method!=='POST')return respond(response,405,{error:'METHOD_NOT_ALLOWED'});
  const parsed=await parseBody(request);
  if(parsed.error)return respond(response,parsed.status,{error:parsed.error});
  const {commands,token}=parsed.body??{};
  const {status,ledger,...result}=preview?previewOrderBatch(await readLedger(file),commands):
   await submit(commands,token);
  return respond(response,status,result);
 }catch{
  if(!response.destroyed)respond(response,503,{error:'ORDER_STORAGE_UNAVAILABLE'});
 }
});
server.listen(Number(process.env.ORDERS_PORT??4318),'127.0.0.1',()=>{
 console.log(JSON.stringify({port:server.address().port}));
});
