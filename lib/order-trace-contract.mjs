import {randomUUID} from 'node:crypto';

const routes=new Set(['/orders','/summary','/health','/ready']);
const methods=new Set(['GET','POST','HEAD']);
const storageErrors=new Set(['DATA_JSON','DATA_RECORD','DATA_INDEX','DATA_READ','DATA_MISSING','DATA_VERSION','EACCES']);

export function startOrderTrace({clock=()=>performance.now(),now=Date.now,identifier=randomUUID}={}){
 return {id:identifier(),at:new Date(now()).toISOString(),started:clock()};
}

export function finishOrderTrace(trace,{method,pathname,status,error},clock=()=>performance.now()){
 const response=Number.isInteger(status)&&status>=100&&status<=599?status:500;
 const route=routes.has(pathname)?pathname:'unmatched';
 const duration=clock()-trace.started;
 return {id:trace.id,at:trace.at,route,method:methods.has(method)?method:'other',status:response,
  durationMs:Number.isFinite(duration)?Math.max(0,Math.round(duration)):0,
  outcome:response<400?'ok':response<500?'client':storageErrors.has(error)?'storage':'internal'};
}
