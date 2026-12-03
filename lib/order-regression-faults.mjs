export const orderRegressionFaults={
 duplicate:{title:'重复请求又创建订单',practice:'提交相同的键和内容两次，断言第二次标记为重放，并通过列表核对只有一笔订单。'},
 overwrite:{title:'同键冲突覆盖原订单',practice:'用相同键提交修改过金额的订单，断言返回 409 和 KEY_CONFLICT，再以原内容重放。'},
 'restart-receipt':{title:'重启后忽略已持久化的回执',practice:'成功写入后插入 restart 步骤，再重放原请求，断言原订单编号和重放标识。'}
};

export function orderRegressionFaultSource(fault){
 return `import {applyOrderSubmission,createOrderSubmit as create,normalizeOrderSubmission} from './reference.mjs';
export function createOrderSubmit(store){
 const received=new Set();
 return create(store,(ledger,key,body)=>{
  const result=applyOrderSubmission(ledger,key,body);
  const fault=${JSON.stringify(fault)};
  const submission=normalizeOrderSubmission(key,body);
  if(submission.error)return result;
  const receipt=ledger.receipts.find(entry=>entry.key===key);
  const firstInProcess=!received.has(key);
  received.add(key);
  if(fault==='overwrite'&&result.status===409){
   const orders=ledger.orders.slice();
   const order={...orders[receipt.index],customer:submission.customer,amount:submission.amount};
   orders[receipt.index]=order;
   return {status:201,body:{order},replayed:false,ledger:{...ledger,orders}};
  }
  if((fault==='duplicate'&&result.replayed)||
     (fault==='restart-receipt'&&firstInProcess&&receipt)){
   let index=ledger.orders.length+1;
   while(ledger.receipts.some(entry=>entry.key==='internal-'+index))index++;
   return applyOrderSubmission(ledger,'internal-'+index,body);
  }
  return result;
 });
}
`;
}
