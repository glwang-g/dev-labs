import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {rustPiLabs} from './curriculum.mjs';

const loop = rustPiLabs.find(lab=>lab.id==='loop');
const starter = await fs.readFile(new URL('../templates/rust-pi/loop/lib.rs', import.meta.url),'utf8');
const defaults = {title:'Rust × Pi · 工具结果如何进入历史', steps:[
  {kind:'read', title:'阅读修复前的示例', text:'找出两次调用 reply 的位置。留意第二次调用前，哪几条消息已经写入 history。', example:true},
  {kind:'predict', title:'预测第二次模型请求', text:''},
  {kind:'code', title:'修复并验收代码', text:''}
]};
const text = (value,max) => typeof value==='string' ? value.trim().slice(0,max) : '';
const error = (status,message) => Object.assign(new Error(message),{status});
const publicAssignment = ({id,version,plan,index,revision,code,result,question})=>({id,version,plan,index,revision,code,result,
  ...(question && plan.steps[index]?.kind==='predict' && {question:{prompt:question.prompt,snippet:question.snippet,
    choices:question.choices.map(({id,label})=>({id,label}))}})});

function readQuestion(input) {
  const title=text(input?.title,100), concept=text(input?.concept,150), prompt=text(input?.prompt,2000);
  const snippet=text(input?.snippet,6000), explanation=text(input?.explanation,2000);
  const choices=Array.isArray(input?.choices)&&input.choices.length<=4
    ? input.choices.map((choice,index)=>({id:String(index+1),label:text(choice?.label,500),feedback:text(choice?.feedback,1200)}))
      .filter(choice=>choice.label) : [];
  const answer=choices.find(choice=>choice.id===input?.answer)?.id;
  if(!title||!concept||!prompt||!snippet||!explanation||choices.length<2||!answer||
    new Set(choices.map(choice=>choice.label)).size!==choices.length) {
    throw error(400,'请填写题名、知识点、代码片段、题干和解析，并提供 2 至 4 个不同选项，标出一个正确答案。');
  }
  return {title,concept,prompt,snippet,choices,answer,explanation};
}

function readPlan(input) {
  const title=text(input?.title,100);
  const steps=Array.isArray(input?.steps)?input.steps:[];
  if (!title || steps.length>8 || steps.length<2 ||
    steps.some(step=>!['read','predict','code'].includes(step?.kind)||!text(step.title,100))) {
    throw error(400,'请填写课程和步骤名称，课程最多支持八步。');
  }
  const checks=steps.filter(step=>step.kind!=='read');
  if (checks.length!==2 || checks[0].kind!=='predict' || checks[1].kind!=='code') {
    throw error(400,'请保留一个预测步骤和一个代码验收步骤，并将预测放在代码验收之前。');
  }
  return {title,...(input.questionId && {questionId:input.questionId}),steps:steps.map(step=>({kind:step.kind,title:text(step.title,100),
    text:text(step.text,2000),example:step.kind==='read'&&step.example===true}))};
}

export function createCourseStudio(directory,verify,active) {
  const file=path.join(directory,'course-studio.json');
  let queue=Promise.resolve();
  const catalog={starter,question:loop.before,choices:loop.predictionChoices,codeBrief:loop.brief};
  function transact(change) {
    const operation=queue.catch(()=>{}).then(async()=>{
      const db=await fs.readFile(file,'utf8').then(JSON.parse).catch(err=>{
        if(err.code!=='ENOENT')throw err;
        return {drafts:{},versions:[],assignments:[]};
      });
      const result=await change(db);
      if (result.write) {
        await fs.writeFile(file+'.tmp',JSON.stringify(db),{mode:0o600});
        await fs.rename(file+'.tmp',file);
      }
      return result.value;
    });
    queue=operation;
    return operation;
  }
  const questionsFor=(db,actor)=>(db.questions||[]).filter(question=>question.owner===actor);
  const teacherView=(db,actor,learners)=>({catalog,predictionAnswer:loop.predictionAnswer,learners,plan:db.drafts[actor]||defaults,
    questions:questionsFor(db,actor).map(({owner,...question})=>question),
    versions:db.versions.filter(item=>item.teacher===actor).map(({number,plan})=>({number,title:plan.title})).reverse(),
    progress:db.assignments.filter(item=>item.teacher===actor && active(item.student,actor))
      .map(({id,student,version,plan,index})=>({id,student,version,title:plan.title,done:index,total:plan.steps.length,next:plan.steps[index]?.title}))});
  const studentAssignment=(db,actor,id)=>{
    const item=db.assignments.find(item=>item.id===id&&item.student===actor);
    if (!item) throw error(404,'找不到这门课程。');
    return item;
  };
  function currentStep(item,body,kind) {
    if (item.revision!==body.revision || item.plan.steps[item.index]?.kind!==kind) {
      throw error(409,'课程进度已更新，请重新打开本课。');
    }
  }
  async function submitCode(actor,body) {
    const code=body.code;
    if(typeof code!=='string'||!code.trim()||Buffer.byteLength(code)>40000)
      throw error(400,'请填写 40 KB 以内的 Rust 代码。');
    const entry=await transact(db=>{
      const item=studentAssignment(db,actor,body.id);
      currentStep(item,body,'code');
      if (item.code!==code) delete item.result;
      item.code=code;
      item.revision++;
      return {write:true,value:publicAssignment(item)};
    });
    if(body.action==='save-code')return entry;
    const result=await verify('loop',code);
    return transact(db=>{
      const item=studentAssignment(db,actor,body.id);
      currentStep(item,entry,'code');
      item.result={...result,at:new Date().toISOString()};
      (item.attempts ||= []).push({outcome:result.outcome,at:item.result.at,revision:item.revision});
      if(result.outcome==='passed')item.index++;
      item.revision++;
      return {write:true,value:publicAssignment(item)};
    });
  }
  return async (principal,body,learners)=>{
    const {id:actor,role}=principal;
    const {action}=body;
    if(role==='student' && ['save-code','run'].includes(action)) return submitCode(actor,body);
    return transact(db=>{
      if(role==='teacher'){
        if(action==='teacher')return {value:teacherView(db,actor,learners)};
        if(action==='save-question'){
          const fields=readQuestion(body.question);
          const existing=questionsFor(db,actor).find(question=>question.id===body.id);
          if(body.id&&!existing)throw error(404,'找不到自己的题目。');
          const id=existing?.id||randomUUID();
          if(existing)existing.fields=fields;
          else (db.questions ||= []).push({id,owner:actor,fields});
          return {write:true,value:{...teacherView(db,actor,learners),savedQuestion:id}};
        }
        if(action==='assign'){
          const version=db.versions.find(item=>item.teacher===actor&&item.number===body.version);
          if(!version)throw error(404,'请选择自己已发布的课程版本。');
          if(!Array.isArray(body.students)||!body.students.length)throw error(400,'请至少选择一名学员。');
          const students=[...new Set(body.students)];
          if(students.some(student=>typeof student!=='string'||!active(student,actor)))
            throw error(403,'只能分配给已绑定学员。');
          const assigned=new Set(db.assignments.filter(item=>item.teacher===actor&&item.version===version.number)
            .map(item=>item.student));
          const additions=students.filter(student=>!assigned.has(student));
          for(const student of additions) {
            db.assignments.push({id:randomUUID(),teacher:actor,student,version:version.number,
              plan:version.plan,question:version.question,index:0,revision:0,code:starter});
          }
          return {write:additions.length>0,value:teacherView(db,actor,learners)};
        }
        if(!['save','publish'].includes(action))throw error(403,'此操作仅向学员开放。');
        const plan=readPlan(body.plan);
        const question=questionsFor(db,actor).find(item=>item.id===plan.questionId)?.fields;
        if(plan.questionId&&!question)throw error(404,'请选择自己题库里的预测题。');
        if(action==='publish'){
          const emptyRead=plan.steps.find(step=>step.kind==='read'&&!step.text&&!step.example);
          if(emptyRead)throw error(400,'阅读步骤「'+emptyRead.title+'」需要填写说明或附上示例。');
          const previous=db.versions.findLast(item=>item.teacher===actor);
          const unchanged=JSON.stringify(previous?.plan)===JSON.stringify(plan)&&
            JSON.stringify(previous?.question)===JSON.stringify(question);
          const version=unchanged?previous:{teacher:actor,number:(previous?.number||0)+1,plan,question};
          if(version!==previous)db.versions.push(version);
        }
        db.drafts[actor]=plan;
        return {write:true,value:teacherView(db,actor,learners)};
      }
      if(role!=='student')throw error(403,'课程仅向教师和学员开放。');
      if(action==='student')return {value:{catalog,assignments:db.assignments.filter(item=>item.student===actor)
        .map(({id,version,plan,index})=>({id,version,title:plan.title,done:index,total:plan.steps.length}))}};
      if(!['open','read','predict'].includes(action))throw error(403,'此操作仅向教师开放。');
      const item=studentAssignment(db,actor,body.id);
      if(action==='open')return {value:publicAssignment(item)};
      currentStep(item,body,action);
      let feedback;
      if(action==='predict'){
        const choice=(item.question?.choices||loop.predictionChoices).find(option=>option.id===body.answer);
        if(!choice)throw error(400,'请选择一个答案。');
        if(body.answer!==(item.question?.answer||loop.predictionAnswer))return {value:{...publicAssignment(item),correct:false,
          feedback:choice.feedback||(item.question?'判断有误。请再对照题目中的代码片段。':'再看看第二次调用 reply 之前，哪些消息真的被追加到了 history。')}};
        feedback=item.question?.explanation||'原代码只把 User 和 Call 发给了模型。';
      }
      item.index++;
      item.revision++;
      return {write:true,value:{...publicAssignment(item),correct:true,feedback}};
    });
  };
}
