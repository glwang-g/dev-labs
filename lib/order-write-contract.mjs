export function emptyOrderLedger(){
 return {version:1,orders:[],receipts:[]};
}

export function normalizeOrderSubmission(key,body){
 if(typeof key!=='string'||!/^[A-Za-z0-9._-]{1,80}$/.test(key)){
  return {error:'INVALID_KEY'};
 }
 if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).length!==2||!Object.hasOwn(body,'customer')||!Object.hasOwn(body,'amount')||
    typeof body.customer!=='string'||!body.customer.trim()||body.customer.trim().length>100||
    !Number.isSafeInteger(body.amount)||body.amount<0){
  return {error:'INVALID_ORDER'};
 }
 return {key,customer:body.customer.trim(),amount:body.amount===0?0:body.amount};
}

export function applyOrderSubmission(ledger,key,body){
 const submission=normalizeOrderSubmission(key,body);
 if(submission.error)return {status:400,body:{error:submission.error},ledger};
 const existing=ledger.receipts.find(receipt=>receipt.key===submission.key);
 if(existing){
  const order=ledger.orders[existing.index];
  if(order.customer!==submission.customer||order.amount!==submission.amount){
   return {status:409,body:{error:'KEY_CONFLICT'},ledger};
  }
  return {status:201,body:{order},replayed:true,ledger};
 }
 const index=ledger.orders.length;
 const order={id:`order-${index+1}`,customer:submission.customer,amount:submission.amount};
 return {status:201,body:{order},replayed:false,ledger:{
  version:ledger.version,orders:[...ledger.orders,order],receipts:[...ledger.receipts,{key:submission.key,index}]
 }};
}

export function createOrderSubmit({read,save},decide=applyOrderSubmission){
 let previous=Promise.resolve();
 return function submit(key,body){
  const pending=previous.then(async()=>{
   const ledger=await read();
   const result=decide(ledger,key,body);
   if(result.ledger!==ledger)await save(result.ledger);
   return result;
  });
  previous=pending.catch(()=>{});
  return pending;
 };
}
