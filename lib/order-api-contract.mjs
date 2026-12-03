import {isDeepStrictEqual} from 'node:util';

const request=(rule,url,status,body)=>({rule,url,method:'GET',status,...(body===undefined?{}:{body})});

export function orderApiContract(orders,{customer='Ada',step=1}={}){
 const paid=orders.filter(order=>order.status==='paid');
 const byCustomer=paid.filter(order=>order.customer===customer);
 const encoded=encodeURIComponent(customer);
 const total=paid.reduce((sum,order)=>sum+order.amount,0);
 const page=(items,limit,offset)=>({data:items.slice(offset,offset+limit),pagination:{limit,offset,total:items.length}});
 return [
  request('legacy-list','/orders',200,paid),
  request('legacy-filter','/orders?customer='+encoded,200,byCustomer),
  request('legacy-summary','/summary',200,{total}),
  request('page-first','/v2/orders?limit=1&offset=0',200,page(paid,1,0)),
  request('page-next','/v2/orders?limit=1&offset=1',200,page(paid,1,1)),
  request('page-filter-first','/v2/orders?customer='+encoded+'&limit=1&offset='+step,200,page(byCustomer,1,step)),
  request('page-default','/v2/orders',200,page(paid,20,0)),
  request('page-no-customer','/v2/orders?customer=__missing__',200,page([],20,0)),
  request('page-past-end','/v2/orders?limit=2&offset=100',200,page(paid,2,100)),
  request('page-invalid-limit','/v2/orders?limit=0',400),
  request('page-invalid-offset','/v2/orders?offset=-1',400),
  request('page-wide-limit','/v2/orders?limit=101',400),
  request('page-unsafe-offset','/v2/orders?offset=9007199254740992',400),
  request('missing-route','/v2/missing',404),
  {...request('invalid-method','/v2/orders',405),method:'POST'}
 ];
}

export function matchOrderApiContract(expected,observed){
 return expected.map(item=>{
  const actual=observed[item.rule];
  return {rule:item.rule,passed:Boolean(actual&&actual.status===item.status&&
   (!Object.hasOwn(item,'body')||isDeepStrictEqual(actual.body,item.body)))};
 });
}
