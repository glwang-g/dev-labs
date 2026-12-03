import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectJourney} from '../lib/project-journey.mjs';

test('engineering journey reflects real prerequisites, the seven-day boundary, and linked deliveries',()=>{
  assert.deepEqual(projectJourney({}).map(item=>item.status),['available','locked','locked','locked','locked','locked','locked']);
  const state={clubProject:{step:3},inventoryProject:{commit:'inventory',firstDeliveredAt:'2026-11-24T00:00:00.000Z',
    deliveredAt:'2026-11-29T00:00:00.000Z'}};
  const due=Date.parse('2026-12-01T00:00:00.000Z');
  const before=projectJourney(state,due-1);
  assert.deepEqual(before.map(item=>item.status),['completed','completed','available','scheduled','locked','locked','locked']);
  assert.equal(before[3].dueAt,new Date(due).toISOString());
  assert.equal(projectJourney(state,due)[3].status,'available');
  state.inventoryRetest={commit:'source'};
  state.inventoryPort={sourceCommit:'source',draft:{secret:'not exposed'}};
  const after=projectJourney(state,due);
  assert.deepEqual(after.map(item=>item.status),['completed','completed','available','completed','started','locked','locked']);
  assert.doesNotMatch(JSON.stringify(after),/secret/);
});
