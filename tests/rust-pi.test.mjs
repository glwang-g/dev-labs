import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRustPi,rustPiEvidence} from '../lib/rust-pi.mjs';
import {inspectRustToolchain} from '../lib/inventory-rust-verify.mjs';

const passBatch = `
pub fn assemble(requests:&[String], completed:Vec<ToolResult>)->Result<Vec<ToolResult>,String>{
 let mut values=std::collections::HashMap::new();
 for result in completed { if values.insert(result.call_id.clone(),result).is_some(){return Err("duplicate".into())} }
 let mut out=Vec::new();
 for id in requests {out.push(values.remove(id).ok_or("missing")?);}
 if values.is_empty(){Ok(out)}else{Err("unknown".into())}
}`;
const passReplay = `
pub fn pending_after_restart(file:&Path)->Result<Vec<String>,String>{
 let log=match std::fs::read_to_string(file){Ok(s)=>s,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(vec![]),Err(e)=>return Err(e.to_string())};
 let mut ids=Vec::new(); let mut done=std::collections::HashSet::new();
 for (i,line) in log.lines().enumerate(){match line.split('\\t').collect::<Vec<_>>().as_slice(){
 ["CALL",id] if !id.is_empty()=>{if !ids.contains(id){ids.push(*id)}},
 ["DONE",id] if ids.contains(id)=>{done.insert(*id);},
 _=>return Err((i+1).to_string())}}
 Ok(ids.into_iter().filter(|id|!done.contains(id)).map(String::from).collect())
}`;
const passStream = `{
 let mut text=String::new(); loop {
 if cancelled.load(Ordering::SeqCst){return Err("cancelled".into())}
 let part=next().await;
 if cancelled.load(Ordering::SeqCst){return Err("cancelled".into())}
 match part? {Some(s)=>text.push_str(&s),None=>return Ok(text)}
 }
}`;
const passRetest = `
pub fn settle(active:&[(String,u32)], arrivals:&[(String,u32,String)])->Result<Vec<String>,String>{
 active.iter().map(|(id,v)| {
 let mut results=arrivals.iter().filter(|(a,b,_)|a==id && b==v);
 let found=results.next().ok_or("missing")?.2.clone();
 if results.next().is_some(){return Err("duplicate".into())} Ok(found)
 }).collect()
}`;
function solve(lab,src) {
 switch (lab) {
  case 'loop':return src.replace('history.push(request);','history.push(request); history.push(_result);');
  case 'batch':return src.slice(0,src.indexOf('pub fn assemble'))+passBatch;
  case 'replay':return 'use std::path::Path;\n'+passReplay;
  case 'stream':return src.slice(0,src.indexOf('let mut text')).trimEnd()+passStream.slice(1);
  case 'tail':return src.replace('if kept.is_empty() {\n                let partial', 'let separator=usize::from(!kept.is_empty());\n            let remain=opts.max_bytes.saturating_sub(bytes+separator);\n            if kept.is_empty() || (remain>0 && !line.trim().is_empty() && kept.iter().all(|s|s.trim().is_empty())) {\n                let partial')
    .replace('from_end(line, opts.max_bytes);','from_end(line, remain);').replace('bytes = partial.len();','bytes += separator+partial.len();');
  case 'retest':return passRetest;
 }
}

test('Rust Pi preserves drafts, rejects stale edits and separates independent variants and retests',async t=>{
 if ((await inspectRustToolchain()).status!=='ready') return t.skip('requires Rust and Cargo 1.85+');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-course-test-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let now=Date.now(),state={};
 let handle=createRustPi(directory,()=>now);
 const open=lab=>handle(state,{action:'open',lab});
 const run=(d,code,prediction=d.lesson.id==='loop'?'user-call':'先追踪调用 ID 和返回值，再检查下一次请求。')=>
   handle(state,{action:'run',lab:d.lesson.id,version:d.version,code,prediction});
 await assert.rejects(open('batch'),/先通过/);
 for(const lab of ['loop','batch','replay','stream','tail','retest']){
   if(lab==='retest'){await assert.rejects(open(lab),/尚未开放/);now+=7*86400000;}
   let lesson=await open(lab);
   if(lab==='loop'){
     const saved=await handle(state,{action:'save',lab,version:lesson.version,code:lesson.source+'\n',prediction:'草稿'});
     await assert.rejects(run(lesson,lesson.source),/改变/);
     state=JSON.parse(JSON.stringify(state));handle=createRustPi(directory,()=>now);
     lesson=await open(lab);assert.equal(lesson.version,saved.version);assert.equal(lesson.prediction,'草稿');
     const localContract=path.resolve(path.dirname(lesson.path),'../tests/contract.rs');
     await fs.writeFile(localContract,'#[test] fn local_experiment() {}');
     lesson=await open(lab);
     assert.equal(await fs.readFile(localContract,'utf8'),'#[test] fn local_experiment() {}');
     await fs.appendFile(lesson.path,'// editor\n');await assert.rejects(run(lesson,lesson.source),/改变/);lesson=await open(lab);
     const hinted=await handle(state,{action:'hint',lab,version:lesson.version});assert.equal(hinted.hints.length,1);
     const guided=await handle(state,{action:'coach',lab,version:lesson.version,question:'请追踪调用 ID 的变化'},async()=>({answer:'定位第二次请求'}));
     assert.equal(guided.coach.answer,'定位第二次请求');
   }
   if(['batch','retest'].includes(lab)){
     for(const action of ['hint','coach'])await assert.rejects(handle(state,{action,lab,version:lesson.version}),/独立/);
     assert.equal(lesson.moreHints,false);
   }
   const wrong=await run(lesson,lesson.source);
   assert.equal(wrong.last.outcome,'failed',lab+': '+wrong.last.output);
   assert.match(wrong.last.output,/test result: FAILED/);
   const solution=solve(lab,lesson.source);
   let previous=wrong;
   if(lab==='loop'){
     assert.equal(lesson.lesson.predictionAnswer,undefined);
     assert.equal(wrong.last.predictionStatus,'correct');
     await assert.rejects(run(wrong,lesson.source,'原先未评分的预测草稿'),/请选择/);
     previous=await run(wrong,solution,'user-call-result');
     assert.equal(previous.last.outcome,'passed');
     assert.equal(previous.last.predictionStatus,'incorrect');
     assert.equal(previous.catalog.find(x=>x.id===lab).passed,false);
     await assert.rejects(open('batch'),/先通过/);
     previous=await handle(state,{action:'save',lab,version:previous.version,code:previous.source,prediction:'user-call'});
     assert.equal(previous.last.current,true);
     assert.equal(previous.last.predictionCurrent,false);
     const attemptsBeforeCheck=previous.attempts;
     previous=await handle(state,{action:'check-prediction',lab,version:previous.version});
     assert.equal(previous.predictionCheck,'correct');
     assert.deepEqual(previous.attempts,attemptsBeforeCheck);
     assert.equal(previous.last.predictionStatus,'incorrect');
     assert.equal((await open(lab)).predictionCheck,'correct');
   }
   const right=await run(previous,solution);
   assert.equal(right.last.outcome,'passed',lab+': '+right.last.output);
   if(lab==='loop')assert.equal(right.last.predictionStatus,'correct');
   assert.ok(right.catalog.find(x=>x.id===lab).passed);
 }
 assert.equal(rustPiEvidence(state).length,13);
 assert.equal(rustPiEvidence(state).filter(x=>x.kind==='独立考核').length,2);
});
