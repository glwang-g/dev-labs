import {withLocalHttpExercise} from './local-http-exercise.mjs';
import {orderWriteStarter} from './order-write-workspace.mjs';

export function withOrderWriteRuntime(source,exercise,{reference}={}){
 return withLocalHttpExercise({
  starter:orderWriteStarter,files:['start.mjs','ledger.mjs'],sourceFile:'submission.mjs',source,
  extras:reference?{'reference.mjs':reference}:{}
 },runtime=>exercise({...runtime,async query(key,payload){
  const headers=key!==null&&payload!==undefined?{'Idempotency-Key':key}:{};
  const options=payload===undefined?undefined:{method:'POST',headers,body:JSON.stringify(payload)};
  const response=await runtime.query('/orders',options);
  return {status:response.status,body:response.body,replayed:response.headers.get('idempotency-replayed')};
 }}));
}
