import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {runLocalCommand} from './local-command.mjs';
import {withLocalHttpExercise} from './local-http-exercise.mjs';
import {practiceRuntimeOutcome} from './practice-runtime-diagnostic.mjs';
import {portSamples} from './inventory-port-cases.mjs';
import {inventoryRustFiles,inventoryRustStarter,inventoryRustWorkspace} from './inventory-rust-workspace.mjs';

const minimumMinor=85;
const toolOptions={home:os.homedir(),timeout:5000};
const supported=version=>version&&(+version[1]>1||+version[1]===1&&+version[2]>=minimumMinor);

export async function inspectRustToolchain(){
 const [compiler,cargo]=await Promise.all(['rustc','cargo'].map(command=>runLocalCommand(command,['--version'],toolOptions)));
 const rustc=compiler.code===0&&/^rustc (\d+)\.(\d+)\.(\d+)/m.exec(compiler.output);
 const build=cargo.code===0&&/^cargo (\d+)\.(\d+)\.(\d+)/m.exec(cargo.output);
 return {rustc:rustc?rustc[0].slice(6):null,cargo:build?build[0].slice(6):null,
  status:supported(rustc)&&supported(build)?'ready':'unavailable'};
}

export async function verifyInventoryRust(directory,options){
 return verifyInventoryRustDraft(await inventoryRustWorkspace.inspectDraft(directory),options);
}

const reserve=(id,lines,status)=>({method:'POST',path:'/reservations/'+id,
 body:lines.map(([sku,quantity])=>({sku,quantity})),expected:{status,body:{}}});
const release=(id,status)=>({method:'DELETE',path:'/reservations/'+id,expected:{status,body:{}}});
const stock=body=>({method:'GET',path:'/stock',expected:{status:200,body}});
const independent={initial:{label:8,clip:4,box:3},steps:[
 reserve('one',[['clip',3],['box',2]],201),reserve('batch',[['label',5],['clip',3]],409),
 stock({label:8,clip:1,box:1}),release('batch',404),release('one',200),release('one',200),
 reserve('batch',[['label',5],['clip',3]],201),reserve('batch',[['clip',3],['label',5]],201),
 reserve('third',[['box',3]],201),release('batch',200),stock({label:8,clip:4,box:0})
]};
const retention={initial:{bag:7,tag:4},steps:[
 reserve('old',[['bag',2],['unknown',1]],409),stock({bag:7,tag:4}),release('old',404),
 reserve('old',[['tag',3],['bag',2]],201),reserve('other',[['bag',3]],201),release('old',200),
 reserve('old',[['bag',2],['tag',3]],409),release('old',200),stock({bag:4,tag:4})
]};

export async function verifyInventoryRustDraft(draft,{mode='training'}={}){
 if(mode!=='training'&&(draft.lab!=='transfer'||!draft.committed)){
  throw new Error('请保存 Rust 迁移交付 Lab 后再进行独立考核。');
 }
 const {commit:baselineCommit}=JSON.parse(draft.artifacts['reference.json']);
 if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(baselineCommit??''))throw new Error('JavaScript 基线提交记录无效。');
 const checks=[];
 const check=(rule,passes)=>checks.push({rule,passed:Boolean(passes)});
 const toolchain=await inspectRustToolchain();
 const finish=diagnostic=>({mode,lab:draft.lab,commit:draft.commit,committed:draft.committed,baselineCommit,toolchain,
  revision:createHash('sha256').update(draft.source).digest('hex'),
  ...practiceRuntimeOutcome(checks,diagnostic),checks});
 check('rust-toolchain',toolchain.status==='ready');
 if(toolchain.status!=='ready')return finish({reason:'rust-toolchain-unavailable'});
 const scenarios=[['inventory-atomic',portSamples[0]]];
 if(draft.lab!=='model')scenarios.push(['inventory-identity',portSamples[1]]);
 if(draft.lab==='transfer')scenarios.push(['inventory-release',portSamples[2]]);
 if(mode==='assessment')scenarios.push(['inventory-independent',independent]);
 if(mode==='retention')scenarios.push(['inventory-retention',retention]);

 return withLocalHttpExercise({starter:inventoryRustStarter,files:inventoryRustFiles,sourceFile:'inventory.rs',
  source:draft.source,extras:draft.artifacts},async({file,start,query,diagnostic})=>{
  const root=path.dirname(path.dirname(file));
  const options={...toolOptions,cwd:root,timeout:15000,env:{
   CARGO_HOME:path.join(root,'.cargo-home'),CARGO_TARGET_DIR:path.join(root,'target'),
   RUSTUP_HOME:process.env.RUSTUP_HOME??path.join(os.homedir(),'.rustup')
  }};
  const cargo=(...args)=>runLocalCommand('cargo',args,options);
  const compiled=await cargo('build','--locked','--offline');
  check('rust-build',compiled.code===0);
  if(compiled.code!==0)return finish({reason:compiled.code===null?'rust-build-interrupted':'rust-build-failed'});
  if(draft.lab==='transfer'){
   const listing=await cargo('test','--lib','--locked','--offline','--','--list');
   const tested=listing.code===0&&/: test$/m.test(listing.output)?await cargo('test','--lib','--locked','--offline'):null;
   check('learner-tests',tested?.code===0&&/test result: ok\. [1-9]\d* passed/.test(tested.output));
   if(listing.code===null||tested?.code===null)return finish({reason:'rust-build-interrupted'});
  }
  for(const [rule,{initial,steps}] of scenarios){
   await fs.writeFile(file,JSON.stringify(initial));
   const active=await start();
   if(!active){check('rust-http',false);return finish(diagnostic());}
   const send=(prefix,step)=>query(prefix+step.path,{method:step.method,
    ...(step.body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(step.body)}:{})});
   let matches=true;
   try{
    for(const step of steps){
     const result=await send('',step);
     const reference=await send('/reference',step);
     const value=({status,body})=>({status,body});
     matches=isDeepStrictEqual(value(result),step.expected)&&isDeepStrictEqual(value(reference),step.expected)&&matches;
    }
   }catch{check('rust-http',false);return finish(diagnostic());}
   check(rule,matches);
  }
  return finish();
 });
}
