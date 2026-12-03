import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {previousReport,saveReport,snapshots} from './storage.mjs';
import {reconcileOrders,reportFreshness} from './reconciliation.mjs';

const directory=fileURLToPath(new URL('./data/',import.meta.url));
let writes=Promise.resolve();

function respond(response,status,body){
 response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
 response.end(JSON.stringify(body));
}

async function currentReport(){
 const {orders,payments,source}=await snapshots(directory);
 return {source,report:reconcileOrders(orders,payments)};
}

function publish(){
 const operation=writes.then(async()=>{
  const {source,report}=await currentReport();
  if(report.error)return {status:422,body:report};
  const receipt={version:1,source,report};
  await saveReport(directory,receipt);
  return {status:201,body:receipt};
 });
 writes=operation.catch(()=>{});
 return operation;
}

const server=createServer(async(request,response)=>{
 try{
  const endpoint=request.url;
  if(!['/reconciliation/preview','/reconciliation/report','/reconciliation/latest'].includes(endpoint)){
   return respond(response,404,{error:'NOT_FOUND'});
  }
  if(request.method!==(endpoint==='/reconciliation/report'?'POST':'GET')){
   return respond(response,405,{error:'METHOD_NOT_ALLOWED'});
  }
  if(endpoint==='/reconciliation/report'){
   const {status,body}=await publish();
   return respond(response,status,body);
  }
  if(endpoint==='/reconciliation/preview'){
   const {source,report}=await currentReport();
   return report.error?respond(response,422,report):respond(response,200,{source,report});
  }
  const saved=await previousReport(directory);
  if(!saved)return respond(response,404,{error:'REPORT_NOT_FOUND'});
  let latest;
  try{latest=await currentReport();}catch{}
  const source=latest&&!latest.report.error?latest.source:null;
  return respond(response,200,{freshness:reportFreshness(saved.source,source),saved});
 }catch{
  return respond(response,503,{error:'RECONCILIATION_UNAVAILABLE'});
 }
});
server.listen(Number(process.env.ORDERS_PORT??4318),'127.0.0.1',()=>{
 console.log(JSON.stringify({port:server.address().port}));
});
