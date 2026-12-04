export function newOrderOutbox(){
 return {version:1,items:[]};
}

export function enqueueOrderEvent(outbox,input){
 // Lab 1：验证事件，区分重复、冲突和新版本。返回更新后的队列。
 return {status:501,error:'NOT_IMPLEMENTED',outbox};
}

export function nextOrderEvent(outbox,now){
 // Lab 2：按订单检查最早的未交付事件。
 return null;
}

export function recordOrderEventAttempt(outbox,id,{now,outcome}={}){
 // Lab 2：记录交付或下次尝试时间。
 return {status:501,error:'NOT_IMPLEMENTED',outbox};
}

export function acceptOrderEvent(receipts,input){
 // Lab 1：比较已收事件，产生新回执或返回原回执的重放结果。
 return {status:501,error:'NOT_IMPLEMENTED',receipts};
}

export async function dispatchOrderEvent(outbox,now,send){
 // Lab 2：发出一次请求，根据收到的回执更新队列。
 return {status:501,eventId:null,outcome:'idle',outbox};
}
