import fs from 'node:fs/promises';
import {orderRegressionPractice,readOrderRegression,runOrderRegression} from '../lib/order-regression.mjs';
import {parseOrderRegressionScenario} from '../lib/order-regression-scenario.mjs';

const sample={
 version:1,title:'同键重复提交保留原订单',
 steps:[
  {action:'submit',key:'sample',body:{customer:'Lin',amount:3},expect:{status:201,orderId:'order-1',replayed:false}},
  {action:'submit',key:'sample',body:{customer:'Lin',amount:3},expect:{status:201,orderId:'order-1',replayed:true}},
  {action:'list',expect:{status:200,orderIds:['order-1']}}
 ]
};
const usage='用法：node tools/order-regression.mjs sample | check 场景文件 | run Lab目录 场景文件 | evidence 仓库根目录 | practice 仓库根目录 运行标识';
const [action,target,extra,...trailing]=process.argv.slice(2);
try{
 let result;
 if(trailing.length)throw new Error(usage);
 if(action==='sample'&&!target)result=sample;
 else if(action==='check'&&target&&!extra){
  const {title,steps}=parseOrderRegressionScenario(await fs.readFile(target,'utf8'));
  result={title,steps:steps.length};
 }else if(action==='run'&&target&&extra)result=await runOrderRegression(target,await fs.readFile(extra,'utf8'));
 else if(action==='evidence'&&target&&!extra)result={records:await readOrderRegression(target)};
 else if(action==='practice'&&target&&extra)result=await orderRegressionPractice(target,extra);
 else throw new Error(usage);
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
