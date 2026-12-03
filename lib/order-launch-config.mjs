import path from 'node:path';

const portName='ORDERS_PORT';
const fileName='ORDERS_DATA_FILE';

function configurationError(code,message){
 return Object.assign(new Error(message),{code});
}

export function orderLaunchConfig(projectDirectory,environment={},overrides={}){
 const portValue=overrides.port??environment[portName]??'4318';
 if(typeof portValue!=='string'||!/^(0|[1-9][0-9]{0,4})$/.test(portValue)||Number(portValue)>65535){
  throw configurationError('CONFIG_PORT','ORDERS_PORT 需为 0 至 65535 的十进制整数。');
 }
 const dataFile=overrides.dataFile??environment[fileName]??'orders.json';
 if(typeof dataFile!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}\.json$/.test(dataFile)){
  throw configurationError('CONFIG_DATA_FILE','ORDERS_DATA_FILE 需为 data 目录下的 JSON 文件名。');
 }
 return {host:'127.0.0.1',port:Number(portValue),dataFile:path.join(projectDirectory,'data',dataFile)};
}
