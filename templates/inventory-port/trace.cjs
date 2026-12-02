const fs = require('node:fs');
const path = require('node:path');
const {createService} = require('../inventory-transfer/service.cjs');
const {createInventory} = require(path.resolve(process.argv[2]));

async function trace(scenario) {
  const server = createService(createInventory(scenario.initial));
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  try {
    const origin='http://127.0.0.1:'+server.address().port;
    const results=[];
    for (const step of scenario.steps) {
      const request=step.body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(step.body)};
      const response=await fetch(origin+step.path,{method:step.method,...request});
      results.push({status:response.status,body:await response.json()});
    }
    return results;
  } finally { await new Promise(resolve=>server.close(resolve)); }
}

(async()=>{
  const reports=[];
  for (const scenario of JSON.parse(fs.readFileSync(0,'utf8'))) reports.push(await trace(scenario));
  console.log(JSON.stringify(reports));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
