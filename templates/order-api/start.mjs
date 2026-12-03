import {readFile} from 'node:fs/promises';
import {createApp} from './app.mjs';

const file=new URL('./data/orders.json',import.meta.url);
const store={async load(){
 try{return JSON.parse(await readFile(file,'utf8'));}
 catch(error){if(error.code==='ENOENT')return [];throw error;}
}};
const server=createApp(store);
const raw=process.env.ORDERS_PORT??'4318';
if(!/^\d{1,5}$/.test(raw)||Number(raw)>65535)throw new Error('Invalid ORDERS_PORT');
server.listen(Number(raw),'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port})));
