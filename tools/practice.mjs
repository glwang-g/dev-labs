import {spawn} from 'node:child_process';
import {constants} from 'node:os';
import {fileURLToPath} from 'node:url';
import {describePracticeCli,inspectPracticeCli,inspectPracticeCliOverview,listPracticeCli,resolvePracticeCliInvocation} from '../lib/practice-cli.mjs';
import {inspectPracticeTrackEnvironment} from '../lib/practice-ruleset.mjs';
import {openPracticeReviewBatchStore} from '../lib/practice-review-batch-store.mjs';

const usage='用法：node tools/practice.mjs list [--json] | help 练习 [--json] | overview 学员目录 | env 练习 | 练习 命令 [参数] | package verify|restore 包文件 [参数] | batch create|list|show|run 学员目录 [参数]';
const [track,action,...parameters]=process.argv.slice(2);
const json=value=>process.stdout.write(JSON.stringify(value,null,2)+'\n');

async function run(script,args){
 const file=fileURLToPath(new URL(script,import.meta.url));
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[file,...args],{stdio:'inherit'});
  child.once('error',reject);
  child.once('close',(code,signal)=>resolve(code??(signal&&constants.signals[signal]?128+constants.signals[signal]:1)));
 });
}

try{
 if(!track||track==='--help'){
  console.log(usage);
 }else if(track==='list'&&(!action||action==='--json'&&!parameters.length)){
  const catalog=listPracticeCli();
  if(action==='--json')json({format:'devlabs-practice-cli-1',catalog});
  else for(const item of catalog)console.log(item.track+'  '+item.title);
 }else if(track==='help'&&action&&(!parameters.length||parameters.length===1&&parameters[0]==='--json')){
  const item=describePracticeCli(action);
  if(parameters.length)json(item);
  else{
   console.log(item.title);
   for(const command of item.actions)console.log('  '+[item.track,command.id,...command.parameters].join(' ')+'  '+command.description);
   console.log('Lab：'+item.labs.map(({id})=>id).join('、'));
  }
 }else if(track==='overview'&&action&&!parameters.length){
  json(await inspectPracticeCliOverview(action));
 }else if(track==='env'&&action&&!parameters.length){
  json(await inspectPracticeTrackEnvironment(action));
 }else if(track==='package'&&['verify','restore'].includes(action)){
  process.exitCode=await run('practice-delivery.mjs',[action,...parameters]);
 }else if(track==='batch'){
  const [directory,id,option,...extra]=parameters;
  if(!directory)throw new Error(usage);
  const store=await openPracticeReviewBatchStore(directory);
  if(action==='create'&&id)json(await store.create(parameters.slice(1)));
  else if(action==='list'&&!id)json({items:await store.list()});
  else if(action==='show'&&id&&!option)json(await store.show(id));
  else if(action==='run'&&id&&!extra.length&&(!option||option==='--next')){
   json(await store.run(id,{one:option==='--next'}));
  }else throw new Error(usage);
 }else{
  const resolved=resolvePracticeCliInvocation(track,action,parameters);
  if(resolved.status)json(await inspectPracticeCli(track,resolved.directory));
  else process.exitCode=await run(resolved.script,resolved.arguments);
 }
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
