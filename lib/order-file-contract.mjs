function invalid(code,message){
 throw Object.assign(new Error(message),{code});
}

function orderKey(order){
 const id=order?.id;
 if(!order||typeof order!=='object'||Array.isArray(order)||
    !(typeof id==='string'&&id.trim()||Number.isSafeInteger(id))||
    typeof order.customer!=='string'||!Number.isSafeInteger(order.amount)||order.amount<0||
    !['paid','cancelled'].includes(order.status)){
  invalid('DATA_RECORD','订单需要有效编号、客户名、金额和状态。');
 }
 return String(id);
}

export function indexOrders(orders){
 if(!Array.isArray(orders))invalid('DATA_SHAPE','订单列表必须是数组。');
 const entries=new Map();
 for(const order of orders){
  const key=orderKey(order);
  if(entries.has(key))invalid('DATA_DUPLICATE_ID','订单编号重复。');
  entries.set(key,order);
 }
 return {version:2,orderIds:[...entries.keys()],byId:Object.fromEntries(entries)};
}

export function decodeOrderFile(input){
 let payload;
 try{payload=JSON.parse(input);}catch{invalid('DATA_JSON','订单文件不是有效的 JSON。');}
 if(Array.isArray(payload)){
  indexOrders(payload);
  return {version:1,orders:payload};
 }
 if(!payload||typeof payload!=='object'||!Object.hasOwn(payload,'version')){
  invalid('DATA_SHAPE','订单文件必须包含订单数组或版本化文档。');
 }
 if(payload.version!==2)invalid('DATA_VERSION','订单文件版本不受支持。');
 const {orderIds,byId}=payload;
 if(!Array.isArray(orderIds)||!byId||typeof byId!=='object'||Array.isArray(byId)||
    new Set(orderIds).size!==orderIds.length||Object.keys(byId).length!==orderIds.length){
  invalid('DATA_INDEX','订单索引与记录不一致。');
 }
 const orders=orderIds.map(key=>{
  if(typeof key!=='string'||!Object.hasOwn(byId,key)||orderKey(byId[key])!==key){
   invalid('DATA_INDEX','订单索引与记录不一致。');
  }
  return byId[key];
 });
 return {version:2,orders};
}
