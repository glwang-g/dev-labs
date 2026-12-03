import fs from 'node:fs/promises';
import path from 'node:path';
import {createLocalPracticeDeliveryService,restorePracticeDeliveryPackage} from '../lib/practice-deliveries.mjs';
import {loadPracticeDeliveryPackage} from '../lib/practice-delivery-package.mjs';

const usage='用法：node tools/practice-delivery.mjs verify 包文件 [--report 新文件] | restore 包文件 新目录 | export 练习目录 交付标识 | review 练习目录 交付标识';
const [action,target,option,output,...extra]=process.argv.slice(2);
try{
 if(!target||extra.length)throw new Error(usage);
 let result;
 if(action==='verify'&&(!option||option==='--report'&&output)){
  result=await restorePracticeDeliveryPackage(await loadPracticeDeliveryPackage(path.resolve(target)));
 }else if(action==='restore'&&option&&!output){
  result=await restorePracticeDeliveryPackage(await loadPracticeDeliveryPackage(path.resolve(target)),{destination:path.resolve(option)});
 }else if((action==='export'||action==='review')&&option&&!output){
  const service=createLocalPracticeDeliveryService(path.resolve(target));
  result=action==='export'?await service.exportPackage(option):await service.reverify(option);
 }else throw new Error(usage);
 const report=JSON.stringify(result,null,2)+'\n';
 if(output)await fs.writeFile(path.resolve(output),report,{flag:'wx',mode:0o600});
 process.stdout.write(report);
 if(action==='review'&&result.status!=='passed')process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
