const identifier=/^[a-zA-Z0-9._-]{1,60}$/;
const kinds=new Set(['order.paid','order.cancelled','order.refunded']);
const validId=value=>typeof value==='string'&&identifier.test(value);
const validTime=value=>Number.isSafeInteger(value)&&value>=0;

function envelope(value){
 if(!validId(value?.id)||!validId(value.orderId)||!kinds.has(value.kind)||
    !Number.isSafeInteger(value.orderVersion)||value.orderVersion<1)return null;
 const {id,orderId,kind,orderVersion}=value;
 return {id,orderId,kind,orderVersion};
}

function sameEvent(first,second){
 return first.id===second.id&&first.orderId===second.orderId&&first.kind===second.kind&&first.orderVersion===second.orderVersion;
}

export function newOrderOutbox(){
 return {version:1,items:[]};
}

export function enqueueOrderEvent(outbox,input){
 const event=envelope(input);
 if(!event)return {status:400,error:'INVALID_EVENT',outbox};
 const existing=outbox.items.find(item=>item.event.id===event.id);
 if(existing){
  return sameEvent(existing.event,event)?{status:200,event:existing.event,replayed:true,outbox}:
   {status:409,error:'EVENT_ID_CONFLICT',outbox};
 }
 const peers=outbox.items.filter(item=>item.event.orderId===event.orderId);
 if(peers.some(item=>item.event.orderVersion>=event.orderVersion)){
  return {status:409,error:'ORDER_EVENT_VERSION_CONFLICT',outbox};
 }
 const item={event,attempts:0,nextAt:0,deliveredAt:null};
 return {status:201,event,replayed:false,outbox:{...outbox,items:[...outbox.items,item]}};
}

export function nextOrderEvent(outbox,now){
 if(!validTime(now))throw new Error('投递时间无效。');
 const waiting=new Set();
 for(const item of outbox.items){
  if(item.deliveredAt!==null||waiting.has(item.event.orderId))continue;
  if(item.nextAt<=now)return item;
  waiting.add(item.event.orderId);
 }
 return null;
}

export function recordOrderEventAttempt(outbox,id,{now,outcome}={}){
 if(!validTime(now)||!['delivered','retry'].includes(outcome))return {status:400,error:'INVALID_ATTEMPT',outbox};
 const position=outbox.items.findIndex(item=>item.event.id===id);
 if(position<0)return {status:404,error:'EVENT_NOT_FOUND',outbox};
 const current=outbox.items[position];
 if(current.deliveredAt!==null){
  return outcome==='delivered'?{status:200,outbox}:{status:409,error:'ALREADY_DELIVERED',outbox};
 }
 const early=outbox.items.slice(0,position).some(item=>item.event.orderId===current.event.orderId&&item.deliveredAt===null);
 if(early||current.nextAt>now)return {status:409,error:'EVENT_NOT_READY',outbox};
 const attempts=current.attempts+1;
 const delay=Math.min(60000,1000*2**Math.min(attempts-1,6));
 const item={...current,attempts,deliveredAt:outcome==='delivered'?now:null,
  nextAt:outcome==='retry'?Math.min(Number.MAX_SAFE_INTEGER,now+delay):null};
 const items=outbox.items.slice();
 items[position]=item;
 return {status:200,outbox:{...outbox,items}};
}

export function acceptOrderEvent(receipts,input){
 const event=envelope(input);
 if(!event)return {status:400,error:'INVALID_EVENT',receipts};
 const previous=receipts.find(item=>item.id===event.id);
 if(previous){
  return sameEvent(previous,event)?{status:200,replayed:true,receipts}:
   {status:409,error:'EVENT_ID_CONFLICT',receipts};
 }
 return {status:201,replayed:false,receipts:[...receipts,event]};
}

export async function dispatchOrderEvent(outbox,now,send){
 const next=nextOrderEvent(outbox,now);
 if(!next)return {status:200,eventId:null,outcome:'idle',outbox};
 const eventId=next.event.id;
 const receipt=await send(next.event);
 const outcome=[200,201].includes(receipt?.status)&&receipt.eventId===eventId?'delivered':'retry';
 return {...recordOrderEventAttempt(outbox,eventId,{now,outcome}),eventId,outcome};
}
