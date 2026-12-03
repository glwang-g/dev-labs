import {createHash} from 'node:crypto';
import {changeOrderStatus} from './order-lifecycle-contract.mjs';

const orderId=/^[a-z0-9-]{1,60}$/;
const previewId=/^[a-f0-9]{64}$/;

function commandShape(command){
 return command!==null&&typeof command==='object'&&!Array.isArray(command)&&
  Object.keys(command).length===3&&typeof command.id==='string'&&orderId.test(command.id)&&
  Object.hasOwn(command,'action')&&Object.hasOwn(command,'expectedVersion');
}

export function previewOrderBatch(ledger,commands){
 if(!Array.isArray(commands)||commands.length<1||commands.length>12){
  return {status:400,error:'INVALID_BATCH'};
 }
 const orders=new Map(ledger.orders.map(order=>[order.id,order]));
 const seen=new Set(),changes=[];
 for(const [index,command] of commands.entries()){
  if(!commandShape(command))return {status:400,error:'INVALID_COMMAND',index};
  const {id,action,expectedVersion}=command;
  if(seen.has(id))return {status:400,error:'DUPLICATE_ORDER',index,id};
  seen.add(id);
  const order=orders.get(id);
  if(!order)return {status:404,error:'ORDER_NOT_FOUND',index,id};
  const result=changeOrderStatus(order.current,{action,expectedVersion});
  if(result.status!==200)return {status:result.status,error:result.error,index,id};
  changes.push({id,before:{status:order.current.status,version:order.current.version},
   after:result.current,event:result.event});
 }
 return {status:200,token:createHash('sha256').update(JSON.stringify(changes)).digest('hex'),changes};
}

export function commitOrderBatch(ledger,commands,token){
 if(typeof token!=='string'||!previewId.test(token))return {status:400,error:'INVALID_PREVIEW',ledger};
 const planned=previewOrderBatch(ledger,commands);
 if(planned.status!==200)return {...planned,ledger};
 if(planned.token!==token)return {status:409,error:'PREVIEW_MISMATCH',ledger};
 const byId=new Map(planned.changes.map(change=>[change.id,change]));
 return {...planned,ledger:{...ledger,orders:ledger.orders.map(order=>{
  const change=byId.get(order.id);
  return change?{...order,current:change.after,events:[...order.events,change.event]}:order;
 })}};
}
