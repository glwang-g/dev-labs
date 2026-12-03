import {isDeepStrictEqual} from 'node:util';

function assertScenario(condition,message){
 if(!condition)throw new Error(message);
}

function isObject(value){
 return value!==null&&typeof value==='object'&&!Array.isArray(value);
}

const requestFields={
 submit:new Set(['action','key','body','expect']),
 list:new Set(['action','expect']),
 restart:new Set(['action'])
};
const assertionFields={
 submit:new Set(['status','replayed','orderId','error']),
 list:new Set(['status','orderIds','error'])
};
const orderId=/^order-[1-9]\d*$/;

function validateExpect(action,expect,prefix){
 assertScenario(isObject(expect)&&Object.keys(expect).every(field=>assertionFields[action].has(field)),
  prefix+'包含不支持的断言。');
 const {status,replayed,error,orderIds,orderId:id}=expect;
 assertScenario(Number.isInteger(status)&&status>=200&&status<=599,prefix+'需要有效的 HTTP 状态码。');
 assertScenario(!Object.hasOwn(expect,'replayed')||typeof replayed==='boolean',prefix+'的重放断言必须是布尔值。');
 assertScenario(!Object.hasOwn(expect,'error')||typeof error==='string'&&/^[A-Z_]{1,60}$/.test(error),
  prefix+'需要有效的错误码。');
 assertScenario(!Object.hasOwn(expect,'orderId')||typeof id==='string'&&orderId.test(id),
  prefix+'需要有效的订单编号。');
 assertScenario(!Object.hasOwn(expect,'orderIds')||Array.isArray(orderIds)&&orderIds.length<=24&&
  orderIds.every(value=>typeof value==='string'&&orderId.test(value)),prefix+'需要有效的订单编号列表。');
}

export function parseOrderRegressionScenario(input){
 assertScenario(typeof input==='string'&&Buffer.byteLength(input)<=24000,'场景文件最多 24000 字节。');
 let scenario;
 try{scenario=JSON.parse(input);}catch{throw new Error('场景文件需要有效的 JSON。');}
 assertScenario(isObject(scenario)&&Object.keys(scenario).every(field=>['version','title','steps'].includes(field))&&
  scenario.version===1&&typeof scenario.title==='string'&&scenario.title.trim().length>0&&scenario.title.length<=100,
  '场景需要版本号 1 和有效的标题。');
 assertScenario(Array.isArray(scenario.steps)&&scenario.steps.length>=1&&scenario.steps.length<=24,
  '场景需要 1 至 24 个步骤。');
 for(const [index,step] of scenario.steps.entries()){
  const prefix='第 '+(index+1)+' 步';
  const action=step?.action;
  assertScenario(isObject(step)&&Object.hasOwn(requestFields,action),prefix+'的动作无效。');
  assertScenario(Object.keys(step).every(field=>requestFields[action].has(field)),prefix+'含有不支持的请求字段。');
  if(action==='restart')continue;
  validateExpect(action,step.expect,prefix);
  if(action==='submit'){
   assertScenario(step.key===null||typeof step.key==='string'&&/^[\x20-\x7e]{0,100}$/.test(step.key),
    prefix+'的请求键需要为 null 或可传输的 ASCII 文本。');
   assertScenario(Object.hasOwn(step,'body'),prefix+'需要 JSON 请求体。');
  }
 }
 assertScenario(scenario.steps.some(step=>step.action!=='restart'),'场景至少需要一次订单请求。');
 return scenario;
}

export function compareOrderRegressionResponse(expect,actual){
 const parsed={
  status:actual.status,replayed:actual.replayed,orderId:actual.body?.order?.id,error:actual.body?.error,
  orderIds:Array.isArray(actual.body?.orders)?actual.body.orders.map(order=>order?.id):undefined
 };
 return Object.entries(expect).filter(([field,value])=>!isDeepStrictEqual(parsed[field],value))
  .map(([field,expected])=>({field,expected,actual:parsed[field]??null}));
}
