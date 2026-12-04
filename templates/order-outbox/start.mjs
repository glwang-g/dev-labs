import {createServer} from 'node:http';
import {once} from 'node:events';
import {acceptOrderEvent,dispatchOrderEvent,enqueueOrderEvent,newOrderOutbox} from './outbox.mjs';
import {readState,saveState} from './storage.mjs';

const host='127.0.0.1';
const outbox=()=>readState('outbox',newOrderOutbox);
const receipts=()=>readState('receipts',()=>[]);

function respond(response,status,body){
 response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
 response.end(JSON.stringify(body));
}

async function bodyOf(request){
 const chunks=[];
 let bytes=0;
 for await(const chunk of request.iterator({destroyOnReturn:false})){
  bytes+=chunk.length;
  if(bytes>8192)return null;
  chunks.push(chunk);
 }
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return null;}
}

function serve(handler){
 let pending=Promise.resolve();
 return createServer(async(request,response)=>{
  try{
   const body=request.method==='POST'?await bodyOf(request):undefined;
   if(request.method==='POST'&&body===null)return respond(response,400,{error:'INVALID_BODY'});
   const operation=pending.then(()=>handler(request,response,body));
   pending=operation.catch(()=>{});
   await operation;
  }catch{respond(response,503,{error:'OUTBOX_UNAVAILABLE'});}
 });
}

const receiver=serve(async(request,response,input)=>{
 if(request.url!=='/events')return respond(response,404,{error:'NOT_FOUND'});
 if(request.method!=='POST')return respond(response,405,{error:'METHOD_NOT_ALLOWED'});
 const fault=request.headers['x-devlabs-fault'];
 if(fault==='reject')return respond(response,503,{error:'RECEIVER_BUSY'});
 const current=await receipts();
 const result=acceptOrderEvent(current,input);
 if(result.status>=400)return respond(response,result.status,{error:result.error});
 if(result.receipts!==current)await saveState('receipts',result.receipts);
 if(fault==='disconnect')return response.destroy();
 respond(response,result.status,{eventId:fault==='mismatch'?input.id+'-wrong':input.id,replayed:result.replayed});
});

receiver.listen(0,host);
await once(receiver,'listening');

async function send(event,fault){
 try{
  const response=await fetch('http://'+host+':'+receiver.address().port+'/events',{
   method:'POST',headers:{'Content-Type':'application/json','x-devlabs-fault':fault},
   body:JSON.stringify(event),signal:AbortSignal.timeout(1000),redirect:'error'
  });
  const body=await response.json();
  return {status:response.status,eventId:body.eventId};
 }catch{return null;}
}

const sender=serve(async(request,response,input)=>{
 const endpoint=request.url;
 if(!['/outbox','/outbox/dispatch','/receipts'].includes(endpoint)){
  return respond(response,404,{error:'NOT_FOUND'});
 }
 if(request.method==='GET'&&endpoint!=='/outbox/dispatch'){
  return respond(response,200,endpoint==='/outbox'?await outbox():{receipts:await receipts()});
 }
 if(request.method!=='POST'||endpoint==='/receipts')return respond(response,405,{error:'METHOD_NOT_ALLOWED'});
 const current=await outbox();
 if(endpoint==='/outbox'){
  const {status,outbox:updated,...result}=enqueueOrderEvent(current,input);
  if(updated!==current)await saveState('outbox',updated);
  return respond(response,status,result);
 }
 const {now,fault=''}=input;
 if(!Number.isSafeInteger(now)||now<0||!['','reject','disconnect','mismatch'].includes(fault)){
  return respond(response,400,{error:'INVALID_TICK'});
 }
 const {status,outbox:updated,...result}=await dispatchOrderEvent(current,now,event=>send(event,fault));
 if(updated!==current)await saveState('outbox',updated);
 respond(response,status,result);
});

sender.listen(Number(process.env.ORDERS_PORT??4318),host,()=>{
 console.log(JSON.stringify({port:sender.address().port}));
});
