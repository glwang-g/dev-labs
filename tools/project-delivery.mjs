import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {importDeliveryPackage,loadDeliveryPackage} from '../lib/project-delivery-package.mjs';
import {runLocalCommand as command} from '../lib/local-command.mjs';
import {createInventoryPort} from '../lib/inventory-port.mjs';
import {inventoryPort} from '../lib/curriculum.mjs';

const retestTool=fileURLToPath(new URL('./inventory-retest.mjs',import.meta.url));
const portTemplate=fileURLToPath(new URL('../templates/inventory-port',import.meta.url));
const inventoryTemplate=fileURLToPath(new URL('../templates/inventory-transfer',import.meta.url));

async function rerun(directory,{delivery,files}) {
  const project=delivery.project;
  const cwd=path.join(directory,project);
  const scripts={
    club:[['报名与自建回归','check.cjs']],
    inventory:[['库存 HTTP 回归','check.cjs']],
    'inventory-repair':[['自建撤销回归','repair-check.cjs'],['库存 HTTP 回归','check.cjs']]
  };
  if (project==='inventory-port'&&delivery.sourceCommit) {
    try {
      const entries=await Promise.all(inventoryPort.files.map(async file=>{
        const target=path.join(cwd,file);
        if (!(await fs.lstat(target)).isFile()) throw new Error('迁移包缺少普通源码文件。');
        return [file,await fs.readFile(target,'utf8')];
      }));
      const draft=Object.fromEntries(entries);
      const sourceCommit=files.find(file=>file.project==='inventory-retest').refs.find(ref=>ref.role==='source').commit;
      const handle=createInventoryPort({directory:cwd,sourceDirectory:path.join(directory,'inventory-retest'),
        template:portTemplate,inventoryTemplate,command});
      const port=await handle({inventoryPort:{sourceCommit,draft,attempts:[],training:[]}},{action:'check',draft});
      const {attempt}=port;
      return {status:attempt.runtime!=='ready'||Object.values(attempt.diagnostics).some(Boolean)?'unavailable':
        attempt.passed?'passed':'failed',checks:attempt.checks.map(({title,js,python,parity})=>
        ({label:title,passed:js==='passed'&&python==='passed'&&parity===true}))};
    } catch {return {status:'unavailable',checks:[]};}
  }
  if (project==='inventory-retest'&&delivery.baseline) {
    const commit=files.find(file=>file.project===project).refs.find(ref=>ref.role==='delivery').commit;
    const result=await command(process.execPath,[retestTool,'review',cwd,commit],{cwd,timeout:40000,captureChannels:true});
    let reviewed;
    try {reviewed=JSON.parse(result.stdout);} catch {}
    if (!Array.isArray(reviewed?.checks)) return {status:'unavailable',checks:[]};
    return {status:reviewed.passed&&result.code===0?'passed':'failed',
      checks:reviewed.checks.map(({label,passed})=>({label,passed}))};
  }
  if (!Object.hasOwn(scripts,project)) return {status:'unsupported',checks:[]};
  const checks=[];
  for (const [label,script] of scripts[project]) {
    const file=await fs.lstat(path.join(cwd,script)).catch(error=>{
      if (error.code==='ENOENT') return null;
      throw error;
    });
    const args=['--permission','--allow-fs-read='+cwd,'--max-old-space-size=96',
      ...(project==='club'?[]:['--allow-net']),script];
    const result=file?.isFile()?await command(process.execPath,args,{cwd,timeout:8000}):null;
    checks.push({label,passed:result?.code===0});
  }
  return {status:checks.every(item=>item.passed)?'passed':'failed',checks};
}

const usage='用法：node tools/project-delivery.mjs verify 包文件 | restore 包文件 新目录 | review 包文件 [--report 新文件]';
try {
  const [action,filename,option,output,...extra]=process.argv.slice(2);
  if (!filename||extra.length||!(action==='verify'&&!option||
      action==='restore'&&option&&!output||action==='review'&&(!option||option==='--report'&&output))) throw new Error(usage);
  const data=await loadDeliveryPackage(path.resolve(filename));
  const result=await importDeliveryPackage(data,{command,
    destination:action==='restore'?path.resolve(option):undefined,review:action==='review'?rerun:undefined});
  const report=JSON.stringify(result,null,2)+'\n';
  if (output) await fs.writeFile(path.resolve(output),report,{flag:'wx',mode:0o600});
  process.stdout.write(report);
  if (result.review&&result.review.status!=='passed') process.exitCode=1;
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
