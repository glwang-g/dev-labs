import path from 'node:path';

export function orderLaunchConfig(projectDirectory,environment={}){
 // Lab 1: use ORDERS_PORT and ORDERS_DATA_FILE, then check invalid values.
 return {host:'127.0.0.1',port:4318,dataFile:path.join(projectDirectory,'data','orders.json')};
}
