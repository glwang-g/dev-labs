import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {orderLaunchConfig} from './config.mjs';
import {loadOrders} from './store.mjs';

let config;
let stage='configuration';
function failed(error) {
 process.stderr.write(JSON.stringify({stage,code:error.code||'START_FAILED'})+'\n');
 process.exitCode=1;
}
function parseArguments(args){
 const overrides={};
 let check=false;
 for(let i=0;i<args.length;i++){
  const flag=args[i];
  if(flag==='--check'&&!check){check=true;continue;}
  const key=flag==='--port'?'port':flag==='--data-file'?'dataFile':null;
  const value=args[++i];
  if(!key||value===undefined||value.startsWith('--')||Object.hasOwn(overrides,key)){
   throw Object.assign(new Error('Invalid startup arguments'),{code:'CONFIG_ARGUMENTS'});
  }
  overrides[key]=value;
 }
 return {check,overrides};
}

try {
 const {check,overrides}=parseArguments(process.argv.slice(2));
 config=orderLaunchConfig(fileURLToPath(new URL('.',import.meta.url)),process.env,overrides);
 if(config.host!=='127.0.0.1')throw Object.assign(new Error('Expected loopback host'),{code:'CONFIG_HOST'});
 stage='storage';
 await loadOrders(config.dataFile);
 if(check){
  console.log(JSON.stringify({stage:'ready',host:config.host,port:config.port}));
 }else{
  stage='listener';
  const server=createServer(async (request,response)=>{
   let status=200;
   let body;
   try {
    if(request.method!=='GET'){status=405;body={error:'method'};}
    else if(request.url==='/health')body={status:'ok'};
    else if(request.url==='/orders')body=await loadOrders(config.dataFile);
    else {status=404;body={error:'route'};}
   }catch{status=500;body={error:'storage'};}
   response.writeHead(status,{'content-type':'application/json; charset=utf-8'});
   response.end(JSON.stringify(body));
  });
  server.once('error',failed);
  server.listen(config.port,config.host,()=>{
   console.log(JSON.stringify({stage:'listening',host:config.host,port:server.address().port}));
  });
 }
}catch(error){failed(error);}
