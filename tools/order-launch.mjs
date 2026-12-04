import path from 'node:path';
import {runLocalCommand} from '../lib/local-command.mjs';
import {orderLaunchLabs,orderLaunchPractice} from '../lib/curriculum.mjs';
import {openLaunchLab,prepareLaunchRepository,saveLaunchDraft} from '../lib/order-launch-workspace.mjs';
import {verifyLaunchLab} from '../lib/order-launch-verify.mjs';
import {deliverLaunch,launchEvidence,runLaunchAssessment} from '../lib/order-launch-evidence.mjs';

const usage='用法：node tools/order-launch.mjs labs | prepare|check|save|verify|practice|assess|retest|deliver|evidence 练习目录 | lab 根目录 Lab标识';
const [action,target,lab,...extra]=process.argv.slice(2);
try {
 if(action==='labs'&&!target){
  console.log(JSON.stringify(orderLaunchLabs,null,2));
  process.exit(0);
 }
 if(!target||extra.length||(action==='lab'?!lab:Boolean(lab)))throw new Error(usage);
 const directory=path.resolve(target);
 if(action==='prepare'){
  await prepareLaunchRepository(directory);
  console.log(JSON.stringify({directory,ready:true}));
 }else if(action==='check'){
  const env=Object.fromEntries(['ORDERS_PORT','ORDERS_DATA_FILE'].filter(key=>Object.hasOwn(process.env,key))
   .map(key=>[key,process.env[key]]));
  const result=await runLocalCommand(process.execPath,['start.mjs','--check'],{cwd:directory,env});
  process.stdout.write(result.output);
  if(result.code!==0)process.exitCode=1;
 }else if(action==='lab'){
  console.log(JSON.stringify(await openLaunchLab(directory,lab),null,2));
 }else if(action==='save'){
  console.log(JSON.stringify(await saveLaunchDraft(directory),null,2));
 }else if(['verify','assess','retest'].includes(action)){
  const result=await runLaunchAssessment(directory,{verify:'training',assess:'assessment',retest:'retention'}[action]);
  console.log(JSON.stringify(result,null,2));
  if(!result.passed)process.exitCode=1;
 }else if(action==='practice'){
  const {lab,checks}=await verifyLaunchLab(directory);
  const exercises=checks.filter(check=>!check.passed).map(({rule})=>({rule,...orderLaunchPractice[rule]}));
  console.log(JSON.stringify({lab,exercises},null,2));
 }else if(action==='evidence'){
  const {records,issues,dueAt,available}=await launchEvidence(directory);
  console.log(JSON.stringify({records,dueAt,available,...(issues.length?{issues}:{})},null,2));
 }else if(action==='deliver'){
  console.log(JSON.stringify(await deliverLaunch(directory),null,2));
 }else throw new Error(usage);
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
