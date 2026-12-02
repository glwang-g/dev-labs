const assert=require('node:assert/strict');
const path=require('node:path');
const {createService}=require('./service.cjs');
const {createInventory}=require(path.resolve(process.argv[2]||'store.cjs'));

async function main() {
  const tag=process.argv[3]||'demo';
  const paper='paper-'+tag, ink='ink-'+tag, clips='clips-'+tag;
  const extra=Number(tag)%4||0;
  const initial={[paper]:7+extra,[ink]:4,[clips]:2};
  const service=createService(createInventory(initial));
  await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+service.address().port;
  const reserve=async(id, rows)=>(await fetch(base+'/reservations/'+id,{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(rows.map(([sku,quantity])=>({sku,quantity})))
  })).status;
  const release=async id=>(await fetch(base+'/reservations/'+id,{method:'DELETE'})).status;
  const stock=async()=>await (await fetch(base+'/stock')).json();
  try {
    assert.equal(await reserve('failed',[[paper,2],[ink,5]]),409);
    assert.deepEqual(await stock(),initial,'失败预留不改变任何库存');
    assert.equal(await reserve('one',[[paper,3],[ink,4]]),201);
    assert.equal(await reserve('one',[[ink,4],[paper,3]]),201);
    assert.deepEqual(await stock(),{[paper]:4+extra,[ink]:0,[clips]:2},'同一订单不重复扣减');
    assert.equal(await reserve('one',[[paper,2]]),409);
    assert.equal(await reserve('other',[[paper,4],[clips,2]]),201);
    assert.equal(await reserve('unknown',[['binder',1]]),409);
    assert.equal(await release('missing'),404);
    assert.equal(await release('one'),200);
    assert.equal(await release('one'),200);
    assert.equal(await reserve('one',[[paper,3],[ink,4]]),409);
    assert.deepEqual(await stock(),{[paper]:3+extra,[ink]:4,[clips]:0},'释放只补回对应订单的库存');
    assert.equal(await release('other'),200);
    assert.deepEqual(await stock(),initial);
    console.log('库存服务的预留、冲突、重复请求和撤销均通过。');
  } finally {
    await new Promise(resolve=>service.close(resolve));
  }
}

main().catch(error=>{console.error(error.message);process.exitCode=1;});
