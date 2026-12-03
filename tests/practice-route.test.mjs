import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildEngineeringRoute,collectEngineeringRoute,engineeringRoute,validateEngineeringRoute} from '../lib/practice-route.mjs';
import {practiceCatalog} from '../lib/practice-journey.mjs';

test('engineering route covers the catalog once and rejects circular, repeated and missing prerequisites',()=>{
 assert.doesNotThrow(()=>validateEngineeringRoute());
 const invalid=structuredClone(engineeringRoute);
 invalid[0].tracks[0].prerequisites=['order-reconciliation'];
 assert.throws(()=>validateEngineeringRoute(invalid),/前置练习/);
 const duplicate=structuredClone(engineeringRoute);
 duplicate[1].tracks[0].id='order-launch';
 assert.throws(()=>validateEngineeringRoute(duplicate),/必须唯一/);
 assert.throws(()=>validateEngineeringRoute(engineeringRoute.slice(0,-1)),/未纳入路线/);
});

test('recommended prerequisites distinguish unknown, pending and passed evidence without changing active work',async()=>{
 const ready=await collectEngineeringRoute(async track=>{
  if(track==='order-file')throw new Error('one track unavailable');
  if(track==='order-batch')return {status:'started',directory:'/Users/local/order-batch'};
  if(track==='order-launch')return {status:'started',records:[
   {mode:'assessment',lab:'instances',passed:true,commit:'a'.repeat(40)}
  ]};
  return {status:'available'};
 });
 const rows=new Map(ready.groups.flatMap(group=>group.tracks).map(item=>[item.id,item]));
 assert.equal(rows.get('order-api').status,'available');
 assert.equal(rows.get('order-write').prerequisites[0].status,'unknown');
 assert.equal(rows.get('order-lifecycle').prerequisites[0].status,'pending');
 assert.equal(rows.get('order-batch').status,'active');
 assert.equal(ready.next.track,'order-launch');
 assert.equal(ready.next.id,'deliver');
 assert.equal(JSON.stringify(ready).includes('/Users/local'),false);
});

test('route recommends due reviews first, then available work and the earliest waiting date',()=>{
 const initial=Object.keys(practiceCatalog).map(track=>({track,status:'locked',next:{id:'locked'}}));
 const withItems=(...items)=>buildEngineeringRoute(initial.map(row=>items.find(item=>item.track===row.track)??row));
 const pending={track:'order-launch',status:'completed',next:{id:'scheduled',dueAt:'2026-12-10T00:00:00Z'}};
 const later={track:'order-write',status:'completed',next:{id:'scheduled',dueAt:'2026-12-12T00:00:00Z'}};
 assert.equal(withItems(later,pending).next.track,'order-launch');
 assert.equal(withItems({...pending,status:'available',next:{id:'prepare'}},later).next.id,'prepare');
 const due={track:'order-write',status:'started',next:{id:'retest',lab:'concurrent'}};
 assert.equal(withItems(pending,due).next.track,'order-write');
 assert.equal(withItems().next,null);
});
