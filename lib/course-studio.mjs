import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {rustPiLabs} from './curriculum.mjs';
import {coursePrepRoles,generateCoursePrep,generateCourseField,generateLessonDraft} from './course-prep.mjs';

const loop = rustPiLabs.find(lab=>lab.id==='loop');
const codeChecks = await Promise.all(['loop','batch','replay'].map(async id=>{
  const {title,brief}=rustPiLabs.find(lab=>lab.id===id);
  const starter=await fs.readFile(new URL(`../templates/rust-pi/${id}/lib.rs`,import.meta.url),'utf8');
  return {id,title,brief,starter};
}));
const starter = codeChecks[0].starter;
const defaults = {title:'Rust × Pi · 工具结果如何进入历史', steps:[
  {kind:'read', title:'阅读修复前的示例', text:'找出两次调用 reply 的位置。留意第二次调用前，哪几条消息已经写入 history。', example:true},
  {kind:'predict', title:'预测第二次模型请求', text:''},
  {kind:'code', title:'修复并验收代码', text:''}
]};
const text = (value,max) => typeof value==='string' ? value.trim().slice(0,max) : '';
const error = (status,message) => Object.assign(new Error(message),{status});
const checkById = id=>codeChecks.find(check=>check.id===(id||'loop'));
const prepFor=(db,teacher)=>db.preparation?.[teacher]||{preferences:'',candidates:[],latest:[],favorites:[]};
const prepView=prep=>({preferences:prep.preferences,request:prep.request,
  batch:prep.latest.map(id=>prep.candidates.find(item=>item.id===id)).filter(Boolean),
  favorites:prep.favorites.map(id=>prep.candidates.find(item=>item.id===id)).filter(Boolean)});

const reviewCriteria=value=>value.split('\n').map(line=>line.trim()).filter(Boolean);
const manualTask=item=>item.inRemediation?item.plan.steps[item.index].remediation:item.plan.steps[item.index];
const submissionFor=item=>item.inRemediation?item.remediationSteps?.[item.index]:item.manualSteps?.[item.index];

function publicAssignment(item) {
  const {id,version,plan,index,revision,question}=item;
  const step=manualTask(item);
  const check=step?.kind==='code'?checkById(step.checkId):null;
  const state=item.codeSteps?.[index];
  const lastResult=Object.values(item.codeSteps||{}).at(-1)?.result;
  const steps=plan.steps.map(({kind},i)=>i===index?{kind,title:step.title,text:step.text,example:step.example,
    knowledge:step.knowledge,codeExample:step.codeExample,criteria:step.criteria,activity:step.activity}:{kind});
  return {id,version,plan:{title:plan.title,steps},index,revision,
    ...(step?.kind==='manual'&&{criteria:step.criteria,submission:submissionFor(item),inRemediation:item.inRemediation===true,
      ...(step.cases?.length&&{casesMode:step.casesMode,cases:step.cases.map(({name,input})=>({name,input}))})}),
    ...(check&&{code:state?.code??item.code??step.starter??check.starter,codeBrief:check.brief,
      result:state?state.result:item.result}),
    ...(!step&&{result:lastResult??item.result}),
    ...(question&&step?.kind==='predict'&&{question:{prompt:question.prompt,snippet:question.snippet,
      choices:question.choices.map(({id,label})=>({id,label}))}})};
}

function sourceCode(code,maxBytes=40000) {
  if(typeof code!=='string'||!code.trim()||Buffer.byteLength(code)>maxBytes)
    throw error(400,'请填写 '+maxBytes/1000+' KB 以内的 Rust 代码。');
  return code;
}

function readCodeStep(step,prep) {
  if(step.checkId&&!checkById(step.checkId))throw error(400,'请选择已有的 Rust 验收规则。');
  const starter=step.starter?sourceCode(step.starter,16000):'';
  let origin;
  if(step.origin){
    const candidate=prep.candidates.find(item=>item.id===step.origin.id);
    if(!candidate||!coursePrepRoles.includes(step.origin.role))throw error(400,'找不到这条备课来源。');
    origin={id:candidate.id,role:step.origin.role,skillVersion:candidate.skillVersion,needsReview:candidate.needsReview,
      acceptance:candidate[step.origin.role].acceptance};
  }
  return {...(step.checkId&&{checkId:step.checkId}),...(starter&&{starter}),
    ...(text(step.concept,150)&&{concept:text(step.concept,150)}),...(origin&&{origin})};
}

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

function readCases(input) {
  if(input==null||input==='')return [];
  let cases=input;
  if(typeof input==='string'){
    try {cases=JSON.parse(input);}
    catch {throw error(400,'验证用例需要是 JSON 列表。');}
  }
  if(!Array.isArray(cases)||cases.length>4||cases.some(item=>!text(item?.name,100)||
    typeof item.input!=='string'||item.input.length>1500||typeof item.expected!=='string'||item.expected.length>1500))
    throw error(400,'请填写至多四个用例，每个包含 name、input、expected，输入和输出各不超过 1500 字。');
  return cases.map(({name,input,expected})=>({name:text(name,100),input,expected}));
}

function checkOutputs(cases,outputs) {
  if(!Array.isArray(outputs)||outputs.length!==cases.length||
    outputs.some(output=>typeof output!=='string'||output.length>3000))
    throw error(400,'请为每条用例提供实际输出，每条最多 3000 字。');
  const normalize=value=>value.replace(/\r\n/g,'\n');
  return cases.map(({name,expected},index)=>({name,passed:normalize(expected)===normalize(outputs[index])}));
}

function readPlan(input,prep) {
  const title=text(input?.title,100);
  const steps=Array.isArray(input?.steps)?input.steps:[];
  if (!title || steps.length>8 || !steps.length ||
    steps.some(step=>!['read','predict','code','manual'].includes(step?.kind)||!text(step.title,100))) {
    throw error(400,'请填写课程和步骤名称，课程最多支持八步。');
  }
  const checks=steps.filter(step=>step.kind!=='read');
  if (!checks.length || checks.filter(step=>step.kind==='predict').length>1) {
    throw error(400,'请保留至少一个验收步骤。每门课可放一道预测题和多道动手题。');
  }
  const support=step=>({
    ...(text(step.knowledge,2000)&&{knowledge:text(step.knowledge,2000)}),
    ...(text(step.codeExample,4000)&&{codeExample:text(step.codeExample,4000)})
  });
  return {title,...(input.questionId && {questionId:input.questionId}),steps:steps.map(step=>({kind:step.kind,title:text(step.title,100),
    text:text(step.text,2000),...(text(step.language,40)&&{language:text(step.language,40)}),example:step.kind==='read'&&step.example===true,
    ...(['manual','code'].includes(step.kind)&&step.role!=='transfer'&&step.origin?.role!=='transfer'&&
      support(step)),
    ...(step.kind==='manual'&&{criteria:text(step.criteria,2000),
      ...(step.cases&&{cases:readCases(step.cases)}),
      ...(step.casesMode==='rust-files'&&{casesMode:'rust-files'}),
      ...(step.activity==='debug'&&{activity:'debug'}),
      ...(step.remediation&&{remediation:{kind:'manual',title:text(step.remediation.title,100),
        text:text(step.remediation.text,2000),criteria:text(step.remediation.criteria,2000),
        trigger:text(step.remediation.trigger,2000),...support(step.remediation)}}),
      ...(coursePrepRoles.includes(step.role)&&{role:step.role})}),
    ...(step.kind==='code'&&readCodeStep(step,prep))}))};
}

export function createCourseStudio(directory,verify,active,completePrep,verifyFiles) {
  const file=path.join(directory,'course-studio.json');
  let queue=Promise.resolve();
  const generating=new Set();
  const runningFiles=new Set();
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
  const teacherView=(db,actor,learners)=>({catalog,codeChecks,rustFiles:Boolean(verifyFiles),predictionAnswer:loop.predictionAnswer,learners,plan:db.drafts[actor]||defaults,
    questions:questionsFor(db,actor).map(({owner,...question})=>question),
    versions:db.versions.filter(item=>item.teacher===actor).map(({number,plan,status})=>({number,title:plan.title,status:status||'published'})).reverse(),
    progress:db.assignments.filter(item=>item.teacher===actor && active(item.student,actor))
      .map(({id,student,version,plan,index})=>({id,student,version,title:plan.title,done:index,total:plan.steps.length,next:plan.steps[index]?.title})),
    reviews:db.assignments.filter(item=>item.teacher===actor && active(item.student,actor) &&
      submissionFor(item)?.status==='pending').map(item=>{
        const task=manualTask(item);
        return {id:item.id,student:item.student,revision:item.revision,title:task.title,
          criteria:task.criteria,items:reviewCriteria(task.criteria),response:submissionFor(item).response,checks:submissionFor(item).checks,
          inRemediation:item.inRemediation===true,trigger:task.remediation?.trigger};
      })});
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
    const code=sourceCode(body.code);
    const entry=await transact(db=>{
      const item=studentAssignment(db,actor,body.id);
      currentStep(item,body,'code');
      const state=(item.codeSteps ||= {})[item.index] ||= {code:item.code,result:item.result};
      if(state.code!==code)delete state.result;
      state.code=code;
      item.revision++;
      return {write:true,value:{assignment:publicAssignment(item),checkId:checkById(item.plan.steps[item.index].checkId).id}};
    });
    if(body.action==='save-code')return entry.assignment;
    const result=await verify(entry.checkId,code);
    return transact(db=>{
      const item=studentAssignment(db,actor,body.id);
      currentStep(item,entry.assignment,'code');
      const checked={...result,at:new Date().toISOString()};
      item.codeSteps[item.index].result=checked;
      (item.attempts ||= []).push({index:item.index,checkId:entry.checkId,outcome:result.outcome,at:checked.at,revision:item.revision});
      if(result.outcome==='passed')item.index++;
      item.revision++;
      return {write:true,value:publicAssignment(item)};
    });
  }
  async function generatePrep(actor,body) {
    const concept=text(body.concept,150),brief=text(body.brief,2000),count=body.count;
    if(!concept||!Number.isInteger(count)||count<1||count>5)throw error(400,'请填写知识点，并选择生成 1 至 5 套。');
    if(generating.has(actor))throw error(409,'上一批候选还在生成，请稍候。');
    generating.add(actor);
    try {
      const next=await generateCoursePrep({concept,brief,count},completePrep);
      return await transact(db=>{
        const prep=prepFor(db,actor);
        prep.candidates.push(...next);
        prep.latest=next.map(item=>item.id);
        prep.request={concept,brief,count};
        (db.preparation ||= {})[actor]=prep;
        return {write:true,value:prepView(prep)};
      });
    } finally {generating.delete(actor);}
  }
  return async (principal,body,learners)=>{
    const {id:actor,role}=principal;
    const {action}=body;
    if(role==='student' && ['save-code','run'].includes(action)) return submitCode(actor,body);
    if(role==='teacher'&&action==='prep-generate')return generatePrep(actor,body);
    if(role==='teacher'&&action==='draft-lesson'){
      const intent=text(body.intent,4000);
      if(!intent)throw error(400,'请先写一段教学意图。');
      if(generating.has(actor))throw error(409,'上一个 AI 请求仍在生成，请稍候。');
      generating.add(actor);
      try {
        const raw=await generateLessonDraft(intent,completePrep);
        try {
          if(!Array.isArray(raw?.steps)||raw.steps.length>6||
            raw.steps.some(step=>!['read','manual'].includes(step?.kind)))
            throw error(400,'活动结构无效。');
          const plan=readPlan({title:raw.title,steps:raw.steps.map(step=>({
            kind:step.kind,role:step.role,activity:step.activity,title:step.title,text:step.text,
            criteria:step.criteria,language:step.language,codeExample:step.codeExample,cases:step.cases
          }))},null);
          if(plan.steps.some(step=>!step.text||step.kind==='manual'&&!step.criteria))throw error(400,'题面或验收项为空。');
          const review=Array.isArray(raw.review)?raw.review.slice(0,6).map(item=>text(item,400)).filter(Boolean):[];
          return {plan,reason:text(raw.reason,800),review};
        }catch {throw error(502,'AI 未返回完整课程草稿，请重试。');}
      }finally{generating.delete(actor);}
    }
    if(role==='teacher'&&action==='trial-rust-files'){
      if(!verifyFiles)throw error(403,'当前环境未启用本机 Rust 文件试跑。');
      const cases=readCases(body.cases);
      if(!cases.length)throw error(400,'请先配置文件用例。');
      const reference=sourceCode(body.reference,16000),incorrect=sourceCode(body.incorrect,16000);
      if(runningFiles.size)throw error(409,'另一次 Rust 文件验收正在运行。');
      runningFiles.add(actor);
      try {
        const correctResults=await verifyFiles(reference,cases);
        const wrongResults=await verifyFiles(incorrect,cases);
        return {reference:correctResults,incorrect:wrongResults,
          verified:correctResults.every(item=>item.passed)&&wrongResults.some(item=>!item.passed&&item.reason==='文件内容不匹配')};
      }finally{runningFiles.delete(actor);}
    }
    if(role==='student'&&action==='run-rust-files'){
      if(!verifyFiles)throw error(403,'当前环境未启用本机 Rust 文件验收。');
      const response=sourceCode(body.response,12000);
      if(runningFiles.size)throw error(409,'另一次 Rust 文件验收正在运行。');
      runningFiles.add(actor);
      try {
        const cases=await transact(db=>{
          const item=studentAssignment(db,actor,body.id);
          currentStep(item,body,'manual');
          const task=manualTask(item);
          if(task.casesMode!=='rust-files'||submissionFor(item)?.status==='pending')throw error(409,'当前步骤无法运行。');
          return {value:task.cases};
        });
        const checks=await verifyFiles(response,cases);
        return await transact(db=>{
          const item=studentAssignment(db,actor,body.id);
          currentStep(item,body,'manual');
          (item.manualSteps ||= {})[item.index]={response,status:'pending',checks};
          item.revision++;
          return {write:true,value:publicAssignment(item)};
        });
      }finally{runningFiles.delete(actor);}
    }
    if(role==='teacher'&&action==='trial-cases'){
      const cases=readCases(body.cases);
      if(!cases.length)throw error(400,'请先添加验证用例。');
      const reference=checkOutputs(cases,body.reference);
      const incorrect=checkOutputs(cases,body.incorrect);
      return {reference,incorrect,verified:reference.every(item=>item.passed)&&incorrect.some(item=>!item.passed)};
    }
    if(role==='teacher'&&action==='draft-field'){
      const kind=body.card?.kind;
      const activity=body.card?.activity;
      const target=body.target;
      const limits={title:100,text:2000,criteria:2000,knowledge:2000,codeExample:4000,concept:150,starter:16000,
        'branch-title':100,'branch-text':2000,'branch-criteria':2000};
      const targets={read:[],manual:['criteria','knowledge','codeExample','branch-title','branch-text','branch-criteria'],
        code:['knowledge','codeExample','concept','starter'],predict:['prediction']};
      if(!Object.hasOwn(targets,kind)||!['title','text',...targets[kind]].includes(target)||
        (activity==='transfer'&&['knowledge','codeExample'].includes(target)))
        throw error(400,'这个活动不支持所选的 AI 字段。');
      const language=kind==='code'?'Rust':text(body.card.language,40);
      const card={kind,...(language&&{language}),...(activity==='debug'||activity==='transfer'?{activity}:{})};
      for(const field of ['title','text',...targets[kind]]){
        if(field===target||field.startsWith('branch-')||field==='prediction')continue;
        if(activity==='transfer'&&['knowledge','codeExample'].includes(field))continue;
        const value=text(body.card[field],Math.min(limits[field],4000));
        if(value)card[field]=value;
      }
      if(kind==='manual'&&body.card.remediation){
        const branch={};
        for(const field of ['title','text','criteria','trigger']){
          if(target==='branch-'+field)continue;
          const value=text(body.card.remediation[field],field==='title'?100:2000);
          if(value)branch[field]=value;
        }
        if(Object.keys(branch).length)card.remediation=branch;
      }
      const brief=text(body.brief,1200);
      const reference=body.reference&&{title:text(body.reference.title,100),
        text:text(body.reference.text,2000),codeExample:text(body.reference.codeExample,4000)};
      if(!brief&&!reference&&!Object.keys(card).some(field=>!['kind','activity'].includes(field)))
        throw error(400,'请先填写卡片的其他内容，或补充本次要求。');
      if(generating.has(actor))throw error(409,'上一个 AI 请求仍在生成，请稍候。');
      generating.add(actor);
      try {
        const value=await generateCourseField({target,card,brief,...(reference&&{reference})},completePrep);
        if(target==='prediction'){
          try {return {value:readQuestion(value)};}
          catch {throw error(502,'AI 未返回完整预测题，请重试。');}
        }
        const max=limits[target];
        if(typeof value!=='string'||!value.trim()||value.trim().length>max)
          throw error(502,'AI 返回的字段为空或超出长度，请重试。');
        return {value:value.trim()};
      }finally{generating.delete(actor);}
    }
    if(role==='teacher'&&action==='try-code'){
      const check=checkById(body.checkId);
      if(!check)throw error(400,'请选择已有的 Rust 验收规则。');
      return verify(check.id,sourceCode(body.code));
    }
    return transact(db=>{
      if(role==='teacher'){
        if(action==='teacher')return {value:teacherView(db,actor,learners)};
        if(action==='review-manual'){
          const item=db.assignments.find(item=>item.id===body.id&&item.teacher===actor&&active(item.student,actor));
          if(!item)throw error(404,'找不到待核对的提交。');
          currentStep(item,body,'manual');
          const submission=submissionFor(item);
          if(submission?.status!=='pending')throw error(409,'这份提交已处理。');
          if(!['passed','revise'].includes(body.decision))throw error(400,'请选择通过或退回修改。');
          const feedback=text(body.feedback,1000);
          const task=manualTask(item);
          const items=reviewCriteria(task.criteria);
          const failed=body.failed??[];
          if(!Array.isArray(failed)||failed.some(i=>!Number.isInteger(i)||i<0||i>=items.length)||
            (body.decision==='passed'&&failed.length))throw error(400,'请核对未通过的验收项。');
          if(body.decision==='revise'&&!feedback)throw error(400,'退回时请填写修改意见。');
          Object.assign(submission,{status:body.decision,feedback,failed:[...new Set(failed)].map(i=>items[i])});
          (item.manualAttempts ||= []).push({index:item.index,remediation:item.inRemediation===true,
            ...structuredClone(submission)});
          if(body.decision==='passed'){
            if(item.inRemediation)delete item.inRemediation;
            else item.index++;
          }else if(task.remediation&&submission.failed.includes(task.remediation.trigger)){
            item.inRemediation=true;
            if(item.remediationSteps)delete item.remediationSteps[item.index];
          }
          item.revision++;
          return {write:true,value:teacherView(db,actor,learners)};
        }
        if(['prep','prep-preference','prep-favorite'].includes(action)){
          const prep=prepFor(db,actor);
          if(action==='prep')return {value:prepView(prep)};
          if(action==='prep-preference')prep.preferences=text(body.preferences,1200);
          if(action==='prep-favorite'){
            if(!prep.candidates.some(item=>item.id===body.id))throw error(404,'找不到自己的备课候选。');
            prep.favorites=body.favorite===true?[...new Set([...prep.favorites,body.id])]:
              prep.favorites.filter(id=>id!==body.id);
          }
          (db.preparation ||= {})[actor]=prep;
          return {write:true,value:prepView(prep)};
        }
        if(action==='save-question'){
          const fields=readQuestion(body.question);
          const existing=questionsFor(db,actor).find(question=>question.id===body.id);
          if(body.id&&!existing)throw error(404,'找不到自己的题目。');
          const id=existing?.id||randomUUID();
          if(existing)existing.fields=fields;
          else (db.questions ||= []).push({id,owner:actor,fields});
          return {write:true,value:{...teacherView(db,actor,learners),savedQuestion:id}};
        }
        if(['edit-version','archive-version','delete-version','restore-version'].includes(action)){
          const version=db.versions.find(item=>item.teacher===actor&&item.number===body.version);
          if(!version)throw error(404,'找不到自己的课程版本。');
          const status=version.status||'published';
          if(action==='edit-version'){
            if(status==='deleted')throw error(409,'请先恢复已删除的课程。');
            return {value:{plan:version.plan}};
          }
          if(action==='archive-version'&&status==='published')version.status='archived';
          else if(action==='delete-version'&&status!=='deleted')version.status='deleted';
          else if(action==='restore-version'&&status!=='published')
            version.status=status==='deleted'?'archived':'published';
          else throw error(409,'课程状态已改变，请刷新页面。');
          return {write:true,value:teacherView(db,actor,learners)};
        }
        if(action==='assign'){
          const version=db.versions.find(item=>item.teacher===actor&&item.number===body.version);
          if(!version)throw error(404,'请选择自己已发布的课程版本。');
          if(version.status&&version.status!=='published')throw error(409,'归档或删除的课程不能再分配。');
          if(!Array.isArray(body.students)||!body.students.length)throw error(400,'请至少选择一名学员。');
          const students=[...new Set(body.students)];
          if(students.some(student=>typeof student!=='string'||!active(student,actor)))
            throw error(403,'只能分配给已绑定学员。');
          const assigned=new Set(db.assignments.filter(item=>item.teacher===actor&&item.version===version.number)
            .map(item=>item.student));
          const additions=students.filter(student=>!assigned.has(student));
          for(const student of additions) {
            db.assignments.push({id:randomUUID(),teacher:actor,student,version:version.number,
              plan:version.plan,question:version.question,index:0,revision:0});
          }
          return {write:additions.length>0,value:teacherView(db,actor,learners)};
        }
        if(!['save','publish'].includes(action))throw error(403,'此操作仅向学员开放。');
        const plan=readPlan(body.plan,prepFor(db,actor));
        const question=questionsFor(db,actor).find(item=>item.id===plan.questionId)?.fields;
        if(plan.questionId&&!question)throw error(404,'请选择自己题库里的预测题。');
        let publishedVersion;
        if(action==='publish'){
          const invalidFiles=plan.steps.find(step=>step.casesMode==='rust-files'&&(!verifyFiles||!step.cases?.length));
          if(invalidFiles)throw error(400,'「'+invalidFiles.title+'」需要本机 Rust 文件执行器和至少一条用例。');
          const missingPrompt=plan.steps.find(step=>step.kind==='manual'&&!step.text);
          if(missingPrompt)throw error(400,'请填写动手题「'+missingPrompt.title+'」的题面。');
          const missingCriteria=plan.steps.find(step=>step.kind==='manual'&&!step.criteria);
          if(missingCriteria)throw error(400,'请填写「'+missingCriteria.title+'」的验收规则。');
          const invalidBranch=plan.steps.find(({criteria,remediation})=>remediation&&
            (!remediation.title||!remediation.text||!remediation.criteria||!reviewCriteria(criteria).includes(remediation.trigger)));
          if(invalidBranch)throw error(400,'请填写「'+invalidBranch.title+'」的补练题面、验收规则，并选择触发的验收项。');
          const emptyRead=plan.steps.find(step=>step.kind==='read'&&!step.text&&!step.example);
          if(emptyRead)throw error(400,'阅读步骤「'+emptyRead.title+'」需要填写说明或附上示例。');
          const previous=db.versions.findLast(item=>item.teacher===actor);
          const unchanged=previous&&(!previous.status||previous.status==='published')&&JSON.stringify(previous.plan)===JSON.stringify(plan)&&
            JSON.stringify(previous?.question)===JSON.stringify(question);
          const version=unchanged?previous:{teacher:actor,number:(previous?.number||0)+1,plan,question};
          if(version!==previous)db.versions.push(version);
          publishedVersion=version.number;
        }
        db.drafts[actor]=plan;
        return {write:true,value:{...teacherView(db,actor,learners),publishedVersion}};
      }
      if(role!=='student')throw error(403,'课程仅向教师和学员开放。');
      if(action==='student')return {value:{catalog,assignments:db.assignments.filter(item=>item.student===actor)
        .map(({id,version,plan,index})=>({id,version,title:plan.title,done:index,total:plan.steps.length}))}};
      if(!['open','read','predict','manual'].includes(action))throw error(403,'此操作仅向教师开放。');
      const item=studentAssignment(db,actor,body.id);
      if(action==='open')return {value:publicAssignment(item)};
      currentStep(item,body,action);
      if(action==='manual'){
        const submissions=item.inRemediation?(item.remediationSteps ||= {}):(item.manualSteps ||= {});
        if(submissions[item.index]?.status==='pending')throw error(409,'作品已提交，等待教师核对。');
        const response=typeof body.response==='string'?body.response.trim():'';
        if(!response||response.length>12000)throw error(400,'请填写 12000 字以内的作品或结果。');
        const task=manualTask(item);
        if(task.casesMode==='rust-files')throw error(400,'请用 Rust 文件验收提交作品。');
        const cases=task.cases;
        const checks=cases?.length?checkOutputs(cases,body.outputs):undefined;
        submissions[item.index]={response,status:'pending',...(checks&&{checks,outputs:body.outputs})};
        item.revision++;
        return {write:true,value:publicAssignment(item)};
      }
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
