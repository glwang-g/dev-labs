import path from 'node:path';
import {inventoryRustEvidence as evidence} from '../lib/inventory-rust-evidence.mjs';
import {inventoryRustWorkspace as workspace} from '../lib/inventory-rust-workspace.mjs';
import {inspectRustToolchain} from '../lib/inventory-rust-verify.mjs';
import {inventoryRustLabs,inventoryRustPractice} from '../lib/curriculum.mjs';

const [action,target,...args]=process.argv.slice(2);
const usage='用法：inventory-rust.mjs labs | preflight | prepare 新目录 JS仓库 JS提交 | lab 仓库 Lab标识 | save|verify|practice|assess|retest|deliver|evidence 目录';
try{
 let result;
 if(action==='labs'&&!target)result=inventoryRustLabs;
 else if(action==='preflight'&&!target){
  result=await inspectRustToolchain();
  if(result.status!=='ready')process.exitCode=1;
 }else{
  if(!target||args.length!==(action==='prepare'?2:action==='lab'?1:0))throw new Error(usage);
  const directory=path.resolve(target);
  if(action==='prepare'){
   await workspace.prepare(directory,path.resolve(args[0]),args[1]);
   result={directory,ready:true};
  }else if(action==='lab')result=await workspace.openLab(directory,args[0]);
  else if(action==='save')result=await workspace.saveDraft(directory);
  else if(action==='deliver')result=await evidence.deliver(directory);
  else if(['verify','assess','retest'].includes(action)){
   result=await evidence.run(directory,{verify:'training',assess:'assessment',retest:'retention'}[action]);
  }else if(action==='evidence'){
   const {location,...report}=await evidence.read(directory);
   result=report;
  }else if(action==='practice'){
   const {records}=await evidence.read(directory);
   const {lab}=await workspace.inspectDraft(directory);
   const latest=records.findLast(record=>record.mode==='training'&&record.lab===lab);
   result={lab,exercises:(latest?.checks??[]).filter(rule=>!rule.passed)
    .map(({rule})=>({rule,task:inventoryRustPractice[rule]}))};
  }else throw new Error(usage);
 }
 console.log(JSON.stringify(result,null,2));
 if(result.passed===false)process.exitCode=1;
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
