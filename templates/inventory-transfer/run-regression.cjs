const path = require('node:path');
const load = name => require(path.resolve(name));

Promise.resolve().then(() => {
  const {createInventory} = load(process.argv[2] || './store.cjs');
  const regression = load(process.argv[3] || './regression.cjs');
  return regression(createInventory);
}).catch(error => {
  console.error(error);
  process.exitCode = error?.code === 'ERR_ASSERTION' ? 3 : 1;
});
