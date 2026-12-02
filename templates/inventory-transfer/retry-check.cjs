const assert = require('node:assert/strict');
const path = require('node:path');
const {createInventory} = require(path.resolve(process.argv[2]));

const initial = {label: 6, tape: 2};
const inventory = createInventory(initial);
const corrected = [{sku: 'label', quantity: 3}, {sku: 'tape', quantity: 2}];

assert.equal(inventory.reserve('batch', [{sku: 'label', quantity: 3}, {sku: 'tape', quantity: 3}]), 409);
assert.deepEqual(inventory.snapshot(), initial);
assert.equal(inventory.reserve('batch', corrected), 201);
assert.deepEqual(inventory.snapshot(), {label: 3, tape: 0});
assert.equal(inventory.reserve('batch', corrected.slice().reverse()), 201);
assert.equal(inventory.reserve('batch', [{sku: 'label', quantity: 1}]), 409);
assert.deepEqual(inventory.snapshot(), {label: 3, tape: 0});
assert.equal(inventory.release('batch'), 200);
assert.deepEqual(inventory.snapshot(), initial);

const restocked = createInventory({label: 5});
assert.equal(restocked.reserve('other', [{sku: 'label', quantity: 3}]), 201);
const request = [{sku: 'label', quantity: 4}];
assert.equal(restocked.reserve('backorder', request), 409);
assert.equal(restocked.release('other'), 200);
assert.equal(restocked.reserve('backorder', request), 201);
assert.deepEqual(restocked.snapshot(), {label: 1});
