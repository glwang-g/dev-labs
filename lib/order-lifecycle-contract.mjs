const transitions={
 capture:{from:'pending',to:'paid'},
 cancel:{from:'pending',to:'cancelled'},
 refund:{from:'paid',to:'refunded'}
};

export function newOrderLifecycle(){
 return {status:'pending',version:0};
}

export function changeOrderStatus(current,command){
 if(typeof command?.action!=='string'||!Object.hasOwn(transitions,command.action)||
    !Number.isSafeInteger(command.expectedVersion)||command.expectedVersion<0){
  return {status:400,error:'INVALID_COMMAND'};
 }
 if(command.expectedVersion!==current.version){
  return {status:409,error:'VERSION_CONFLICT',current};
 }
 const {from,to}=transitions[command.action];
 if(current.status!==from)return {status:409,error:'ILLEGAL_TRANSITION',current};
 const version=current.version+1;
 return {status:200,current:{status:to,version},event:{action:command.action,from,to,version}};
}

export function rebuildOrderLifecycle(events){
 if(!Array.isArray(events))throw new Error('状态历史必须是数组。');
 let current=newOrderLifecycle();
 for(const event of events){
  const result=changeOrderStatus(current,{action:event?.action,expectedVersion:current.version});
  if(result.status!==200||event.from!==result.event.from||event.to!==result.event.to||
     event.version!==result.event.version||Object.keys(event).length!==4){
   throw new Error('状态历史含有无效或乱序的事件。');
  }
  current=result.current;
 }
 return current;
}
