import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {decodeOrderFile,migrate,preview,restore} from './migration.mjs';
import {readSnapshot} from './atomic.mjs';

const file=fileURLToPath(new URL('./data/orders.json',import.meta.url));
const [action,revision,backup]=process.argv.slice(2);
const commands={preview:()=>preview(file),migrate:()=>migrate(file,revision),restore:()=>restore(file,backup,revision)};
if(action){
 try{
  if(!Object.hasOwn(commands,action))throw new Error('Unknown command');
  console.log(JSON.stringify(await commands[action]()));
 }catch(error){console.log(JSON.stringify({code:error.code||'DATA_OPERATION'}));process.exitCode=1;}
}else{
 const server=createServer(async (req,res)=>{
  const send=(status,body)=>{
   res.writeHead(status,{'content-type':'application/json; charset=utf-8'});
   res.end(JSON.stringify(body));
  };
  if(req.method!=='GET')return send(405,{error:'method'});
  if(req.url!=='/orders')return send(404,{error:'route'});
  try{
   const snapshot=await readSnapshot(file);
   return send(200,decodeOrderFile(snapshot.bytes).orders);
  }catch(error){return send(500,{error:error.code||'DATA_READ'});}
 });
 const port=process.env.ORDERS_PORT??'4318';
 if(!/^\d{1,5}$/.test(port)||Number(port)>65535)throw new Error('Invalid ORDERS_PORT');
 server.listen(Number(port),'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port})));
}
