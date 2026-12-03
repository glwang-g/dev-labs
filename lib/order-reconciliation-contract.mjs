import {createHash} from 'node:crypto';

const states=new Set(['pending','paid','cancelled','refunded']);
const identifier=/^[a-zA-Z0-9._-]{1,60}$/;
const order=(id,amount,status)=>({id,amount,status});
const payment=(id,orderId,amount)=>({id,orderId,amount});
const validId=value=>typeof value==='string'&&identifier.test(value);
const validAmount=value=>Number.isSafeInteger(value)&&value>=0;
const ascending=(first,second)=>first<second?-1:first>second?1:0;
const total=items=>items.reduce((sum,item)=>sum+BigInt(item.amount),0n);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const maxRows=2000;

function indexed(input,key,invalid,duplicate,normalize){
 const rows=input?.[key];
 if(input?.version!==1||!Array.isArray(rows)||rows.length>maxRows)return {error:invalid};
 const unique=new Map();
 for(const [index,row] of rows.entries()){
  const parsed=normalize(row);
  if(!parsed)return {error:invalid,index};
  if(unique.has(parsed.id))return {error:duplicate,index,id:parsed.id};
  unique.set(parsed.id,parsed);
 }
 return {rows:[...unique.values()].sort((first,second)=>ascending(first.id,second.id))};
}

function discrepancy(expected,payments){
 if(!expected)return 'missing-order';
 if(expected.status!=='paid')return payments.length?'unexpected-payment':null;
 if(!payments.length)return 'missing-payment';
 if(payments.length>1)return 'multiple-payments';
 return payments[0].amount===expected.amount?null:'amount-mismatch';
}

export function reconcileOrders(ordersDocument,paymentsDocument){
 const orders=indexed(ordersDocument,'orders','INVALID_ORDERS','DUPLICATE_ORDER',row=>
  validId(row?.id)&&validAmount(row.amount)&&states.has(row.status)?
   order(row.id,row.amount,row.status):null);
 if(orders.error)return orders;
 const payments=indexed(paymentsDocument,'payments','INVALID_PAYMENTS','DUPLICATE_PAYMENT',row=>
  validId(row?.id)&&validId(row.orderId)&&validAmount(row.amount)?
   payment(row.id,row.orderId,row.amount):null);
 if(payments.error)return payments;
 const byOrder=new Map(orders.rows.map(row=>[row.id,row]));
 const grouped=new Map();
 for(const row of payments.rows){
  if(!grouped.has(row.orderId))grouped.set(row.orderId,[]);
  grouped.get(row.orderId).push(row);
 }
 const ids=[...new Set([...byOrder.keys(),...grouped.keys()])].sort(ascending);
 const differences=[];
 for(const orderId of ids){
  const expected=byOrder.get(orderId);
  const entries=grouped.get(orderId)??[];
  const kind=discrepancy(expected,entries);
  if(kind)differences.push({orderId,kind,orderStatus:expected?.status??null,
   expected:expected?.status==='paid'?String(expected.amount):'0',
   actual:total(entries).toString(),paymentIds:entries.map(row=>row.id)});
 }
 const expectedTotal=total(orders.rows.filter(item=>item.status==='paid'));
 const actualTotal=total(payments.rows);
 return {version:1,inputs:{orders:digest(orders.rows),payments:digest(payments.rows)},
  totals:{expected:expectedTotal.toString(),actual:actualTotal.toString(),difference:(actualTotal-expectedTotal).toString()},
  differences};
}

export function reportFreshness(saved,current){
 if(!current)return 'unavailable';
 return saved?.orders===current.orders&&saved?.payments===current.payments?'current':'stale';
}
