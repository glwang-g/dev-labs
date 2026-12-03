import {readFile} from 'node:fs/promises';

export async function loadOrders(file){
 let input;
 try{input=await readFile(file,'utf8');}
 catch(error){if(error.code==='ENOENT')return [];throw error;}
 let orders;
 try{orders=JSON.parse(input);}
 catch(error){throw Object.assign(error,{code:'DATA_JSON'});}
 if(!Array.isArray(orders))throw Object.assign(new TypeError('Expected an order array'),{code:'DATA_FORMAT'});
 return orders;
}
