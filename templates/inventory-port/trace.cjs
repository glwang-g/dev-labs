const fs = require('node:fs');
const path = require('node:path');
const {createService} = require('../inventory-transfer/service.cjs');
const [, , source, variant] = process.argv;
const {createInventory} = source==='--fault-model'?require('./fault-model.cjs'):require(path.resolve(source));

const report = entry => fs.writeSync(3, JSON.stringify(entry)+'\n');

async function trace(scenario, index) {
  const server = createService(createInventory(scenario.initial,variant));
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  try {
    const origin='http://127.0.0.1:'+server.address().port;
    for (const [stepIndex,step] of scenario.steps.entries()) {
      const request=step.body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(step.body)};
      const response=await fetch(origin+step.path,{method:step.method,...request});
      report({index,stepIndex,status:response.status,body:await response.json()});
    }
  } finally { await new Promise(resolve=>server.close(resolve)); }
}

(async()=>{
  for (const [index,scenario] of JSON.parse(fs.readFileSync(0,'utf8')).entries()) await trace(scenario,index);
})().catch(error=>{console.error(error.message);process.exitCode=1;});
