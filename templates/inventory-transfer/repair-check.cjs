const {strict:assert}=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const {createService}=require('./service.cjs');
const {createInventory}=require(path.resolve(process.argv[2]||'store.cjs'));

async function main() {
  const example=process.argv[3]||'repair-regression.json';
  const {stock,quantity,expected}=JSON.parse(fs.readFileSync(example,'utf8'));
  const sku='extra-'+(process.argv[4]||'demo');
  const service=createService(createInventory({[sku]:stock}));
  await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+service.address().port;
  const order=url+'/reservations/scenario';
  try {
    assert.equal((await fetch(order,{method:'POST',body:JSON.stringify([{sku,quantity}])})).status,201);
    for(let index=0;index<2;index++) assert.equal((await fetch(order,{method:'DELETE'})).status,200);
    assert.equal((await (await fetch(url+'/stock')).json())[sku],expected,'学员用例：重复撤销后的库存');
    console.log('学员回归用例通过。');
  } finally { await new Promise(resolve=>service.close(resolve)); }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
