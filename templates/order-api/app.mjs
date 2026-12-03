import {createServer} from 'node:http';

export function createApp(store){
 return createServer(async (req,res)=>{
  const send=(status,body)=>{
   res.writeHead(status,{'content-type':'application/json; charset=utf-8'});
   res.end(JSON.stringify(body));
  };
  const url=new URL(req.url,'http://127.0.0.1');
  if(req.method!=='GET')return send(405,{error:'method'});
  if(!['/orders','/summary'].includes(url.pathname))return send(404,{error:'route'});
  try{
   const paid=(await store.load()).filter(order=>order.status==='paid');
   if(url.pathname==='/summary')return send(200,{total:paid.reduce((sum,order)=>sum+order.amount,0)});
   const customer=url.searchParams.get('customer');
   return send(200,customer===null?paid:paid.filter(order=>order.customer===customer));
  }catch{return send(500,{error:'storage'});}
 });
}
