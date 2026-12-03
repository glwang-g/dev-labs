import {finishOrderTrace} from './order-trace-contract.mjs';

export const completeTrace=finishOrderTrace;

export async function readiness(loadOrders){
 try{await loadOrders();return {status:200,body:{status:'ready'}};}
 catch(error){return {status:503,body:{status:'not-ready'},error:error.code};}
}

export function retainEvents(events,event){return [...events,event].slice(-20);}
export function findEvent(events,id){return events.find(item=>item.id===id)??null;}
