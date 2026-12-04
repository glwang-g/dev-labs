import assert from 'node:assert/strict';
import {test} from 'node:test';
import {acceptOrderEvent,enqueueOrderEvent,newOrderOutbox,nextOrderEvent,recordOrderEventAttempt} from '../lib/order-outbox-contract.mjs';

const event=(id,orderId,orderVersion=1,kind='order.paid')=>({id,orderId,orderVersion,kind});

test('outbox protects event identity and order version while preserving other orders',()=>{
 const pending=newOrderOutbox();
 const payment=event('pay-1','a');
 const {outbox}=enqueueOrderEvent(pending,payment);
 assert.deepEqual(pending.items,[]);
 assert.equal(enqueueOrderEvent(outbox,{...payment,extra:'ignored'}).outbox,outbox);
 assert.equal(enqueueOrderEvent(outbox,{...payment,kind:'order.cancelled'}).error,'EVENT_ID_CONFLICT');
 assert.equal(enqueueOrderEvent(outbox,{...payment,id:'alternate'}).error,'ORDER_EVENT_VERSION_CONFLICT');
 assert.equal(enqueueOrderEvent(outbox,event('pay-2','b')).status,201);
 assert.equal(enqueueOrderEvent(outbox,event('broken','b',0)).error,'INVALID_EVENT');
});

test('outbox retries with backoff and preserves per-order sequence while allowing unrelated orders to advance',()=>{
 const events=[event('first','a'),event('second','a',2,'order.refunded'),event('other','b')];
 const start=events.reduce((state,entry)=>enqueueOrderEvent(state,entry).outbox,newOrderOutbox());
 assert.equal(nextOrderEvent(start,0).event.id,'first');
 const retry=recordOrderEventAttempt(start,'first',{now:10,outcome:'retry'}).outbox;
 assert.equal(retry.items[0].nextAt,1010);
 assert.equal(nextOrderEvent(retry,11).event.id,'other');
 assert.equal(recordOrderEventAttempt(retry,'second',{now:12,outcome:'delivered'}).error,'EVENT_NOT_READY');
 const OtherDone=recordOrderEventAttempt(retry,'other',{now:12,outcome:'delivered'}).outbox;
 assert.equal(nextOrderEvent(OtherDone,1009),null);
 assert.equal(nextOrderEvent(OtherDone,1010).event.id,'first');
 const delivered=recordOrderEventAttempt(OtherDone,'first',{now:1010,outcome:'delivered'}).outbox;
 assert.equal(delivered.items[0].attempts,2);
 assert.equal(nextOrderEvent(delivered,1010).event.id,'second');
 assert.equal(recordOrderEventAttempt(delivered,'first',{now:1011,outcome:'delivered'}).outbox,delivered);
});

test('an acknowledgement lost after receipt persistence can be replayed after reload without another event',()=>{
 const paid=event('pay-1','a');
 const first=acceptOrderEvent([],paid);
 assert.equal(first.status,201);
 const recovered=JSON.parse(JSON.stringify(first.receipts));
 assert.deepEqual(acceptOrderEvent(recovered,paid),{status:200,replayed:true,receipts:[paid]});
 assert.equal(acceptOrderEvent(recovered,{...paid,orderId:'b'}).error,'EVENT_ID_CONFLICT');
 assert.deepEqual(recovered,[paid]);
});
