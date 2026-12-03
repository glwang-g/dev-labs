// Lab 1: complete one normalized event for each response.
export function completeTrace(_trace,_request){return null;}

// Lab 2: validate store access and return the readiness response.
export async function readiness(_loadOrders){return {status:200,body:{status:'ready'}};}

// Lab 3: keep the latest 20 records and return only the selected trace.
export function retainEvents(events,event){return [...events,event];}
export function findEvent(_events,_id){return null;}
