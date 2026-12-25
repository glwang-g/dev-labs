import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createAccounts} from '../lib/accounts.mjs';

test('registered course publication snapshots a plan and checks only the current learner step',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-course-studio-'));
  process.env.DEVLABS_DATA_DIR=dir;
  const {createServer}=await import('../server.mjs');
  const checks=[];
  const prompts=[], fieldPrompts=[];
  let missingTask=false,repeatComparison=false,missingExample=false;
  const completePrep=async messages=>{
    const request=JSON.parse(messages[1].content);
    if(request.mode==='plan')return JSON.stringify({steps:['定位输入文件','读取记录','解析字段','按字段排序','写出结果']});
    if(request.mode==='step')return JSON.stringify({hint:'先查看输出路径。',line:1});
    if(request.mode==='scaffold')return JSON.stringify({scaffold:'fn main() { /* TODO: 由学生实现 */ }'});
    if(request.intent)return JSON.stringify({title:'Rust 记录排序',reason:'先练数值排序',review:['确认同分顺序'],
      steps:[{kind:'manual',title:'输出排序文件',text:'提交 Rust 程序和输出',language:'Rust',
        codeExample:'fn main() {}',knowledge:'分数字段按整数比较',
        starter:'fn main() { /* starter-sort */ }',reference:'fn main() { /* teacher-reference-sort */ }',
        incorrect:'fn main() { /* teacher-counterexample-sort */ }',criteria:'按分数降序',cases:[{name:'排序',input:'2 11 20',expected:'20 11 2'}]}]});
    if(request.target){
      fieldPrompts.push(request);
      if(request.target==='prediction')return JSON.stringify({value:{title:'预测筛选结果',concept:'行首匹配',
        prompt:'哪一行会被保留？',snippet:'ERROR one\nINFO ERROR two',choices:[{label:'第一行'},{label:'第二行'}],
        answer:'1',explanation:'只有第一行以 ERROR 开头。'}});
      return JSON.stringify({criteria:['只保留行首匹配的日志。']});
    }
    prompts.push(request);
    const task=checkId=>({title:'验证调用结果',instructions:'核对调用与结果的对应关系',example:missingExample?undefined:'输入 ID 2、1，输出按 ID 对应的结果。',acceptance:'判断结果是否匹配',checkId});
    return JSON.stringify({candidates:Array.from({length:request.count},(_,index)=>({
      title:'备课候选 '+index,scenario:'情境 '+prompts.length+'-'+index,goal:'识别对应的工具结果',misconception:'按到达顺序配对',
      comparison:repeatComparison?'同一套比较摘要':`适合第 ${index+1} 类学员，先观察配对过程。`,
      needsReview:'',practice:task('loop'),transfer:missingTask?null:task('batch'),remediation:task('loop')
    }))});
  };
  const server=createServer({accountMode:true,publicRegistration:true,rustVerifier:Object.assign(async(lab,code)=>{
    checks.push({lab,code});
    return {outcome:code==='correct solution'?'passed':'failed',output:'test output'};
  },{program:async (language,source,cases)=>cases.map(({name,input})=>({name,passed:true,reason:'运行完成',actual:language+':'+input}))}),completePrep,rustFilesVerifier:async(source,cases)=>cases.map(({name})=>({
    name,passed:source==='reference',reason:source==='reference'?'文件内容匹配':'文件内容不匹配'
  }))});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    await fs.rm(dir,{recursive:true,force:true});
  });
  const origin='http://127.0.0.1:'+server.address().port;
  const credentials=name=>({name,email:name+'@example.test',password:'only for test 123'});
  const db=createAccounts(path.join(dir,'accounts.sqlite'));
  await db.add(credentials('teacher'),'teacher');
  await db.add(credentials('second-teacher'),'teacher');
  db.close();
  function client(){
    let cookie='', id='';
    return async (route,body,status=200)=>{
      const response=await fetch(origin+'/api/'+route,{method:'POST',
        headers:{cookie,'x-devlabs-account':id,'content-type':'application/json'},body:JSON.stringify(body)});
      const result=await response.json();
      assert.equal(response.status,status,JSON.stringify(result));
      const session=response.headers.get('set-cookie');
      if(session){cookie=session.split(';')[0];id=result.principal.id;}
      return result;
    };
  }
  const teacher=client(), secondTeacher=client(), learner=client(), other=client();
  const instructor=(await teacher('session',{action:'login',...credentials('teacher')})).principal;
  const secondInstructor=(await secondTeacher('session',{action:'login',...credentials('second-teacher')})).principal;
  const firstStudent=(await learner('session',{action:'register',...credentials('learner')})).principal;
  const student=(await other('session',{action:'register',...credentials('other')})).principal;
  const ask=async (action,fields={},status)=>teacher('course-studio',{action,...fields},status);
  const learn=async (action,fields={},status)=>learner('course-studio',{action,...fields},status);
  const initial=await ask('teacher');
  assert.equal(initial.predictionAnswer,'user-call');
  const emptyRead={...initial.plan,steps:initial.plan.steps.map(step=>step.kind==='read'?{...step,text:'',example:false}:step)};
  await ask('save',{plan:emptyRead});
  await ask('publish',{plan:emptyRead},400);
  const publication=await ask('publish',{plan:initial.plan});
  const {number:version}=publication.versions[0];
  assert.equal(publication.progress.length,0);
  assert.equal((await learn('student')).predictionAnswer,undefined);
  assert.deepEqual((await learn('student')).assignments,[]);
  const study=(action,fields,status)=>other('course-studio',{action,...fields},status);
  const ownCourseId=version=>instructor.id+'/'+version;
  const claim=async version=>(await study('claim',{courseId:ownCourseId(version)})).id;
  await ask('assign',{version,students:[student.id]},403);
  await ask('claim',{courseId:ownCourseId(version)},403);
  await learn('teacher',{},403);
  const first=await learn('claim',{courseId:ownCourseId(version)});
  const firstAgain=await learn('claim',{courseId:ownCourseId(version)});
  assert.equal(firstAgain.id,first.id);
  await claim(version);
  const relation=(await learner('relationships',{action:'request',teacherId:instructor.id})).relationships[0];
  await teacher('relationships',{action:'accept',id:relation.id});
  const assigned=await ask('teacher');
  assert.equal(assigned.progress.length,2);
  assert.equal((await learn('student')).assignments.length,1);
  assert.equal((await other('course-studio',{action:'student'})).assignments.length,1);
  await ask('save',{plan:{...initial.plan,title:'新草稿'}});
  let current=await learn('open',{id:first.id});
  assert.equal(current.plan.title,initial.plan.title);
  assert.equal(initial.catalog.choices.some(item=>item.correct),false);
  await other('course-studio',{action:'open',id:first.id},404);
  const step=(action,fields={},status)=>learn(action,{id:current.id,revision:current.revision,...fields},status);
  await step('run',{code:'correct solution'},409);
  current=await step('read');
  assert.equal((await step('predict',{answer:'user-call-result'})).correct,false);
  assert.equal(checks.length,0);
  current=await step('predict',{answer:'user-call'});
  current=await step('run',{code:'broken solution'});
  assert.equal(current.index,2);
  assert.equal(current.result.outcome,'failed');
  current=await step('run',{code:'correct solution'});
  assert.equal(current.index,3);
  assert.deepEqual(checks.map(item=>item.lab),['loop','loop']);
  const final=(await ask('teacher')).progress.find(item=>item.student===firstStudent.id);
  assert.equal(final.done,final.total);
  await teacher('relationships',{action:'end',id:relation.id});
  assert.deepEqual((await ask('teacher')).progress.map(item=>item.student),[firstStudent.id,student.id]);
  assert.equal((await learn('open',{id:first.id})).index,3);

  const question={title:'结果写到哪里',concept:'消息历史',snippet:'history.push(call);',prompt:'第二次会收到哪条消息？',
    choices:[{label:'调用',feedback:'新版才用这个反馈'},{label:'工具结果',feedback:'先核对 push 的实参'}],
    answer:'1',explanation:'调用已经写入历史。'};
  await ask('save-question',{question:{...question,answer:'4'}},400);
  await learn('save-question',{question},403);
  const questionId=(await ask('save-question',{question})).savedQuestion;
  assert.equal((await ask('teacher')).questions[0].fields.concept,question.concept);
  const plan={...initial.plan,questionId};
  const oldVersion=(await ask('publish',{plan})).versions[0].number;
  const latestQuestion={...question,answer:'2',prompt:'修改后的题目',explanation:'这次改用结果。'};
  await ask('save-question',{id:questionId,question:latestQuestion});
  const newVersion=(await ask('publish',{plan})).versions[0].number;
  assert.equal(newVersion,oldVersion+1);
  const oldId=await claim(oldVersion);
  const newId=await claim(newVersion);
  const original=await study('read',{id:oldId,revision:0});
  assert.deepEqual(original.question,{snippet:question.snippet,prompt:question.prompt,
    choices:[{id:'1',label:'调用'},{id:'2',label:'工具结果'}]});
  const incorrect=await study('predict',{id:oldId,revision:original.revision,answer:'2'});
  assert.equal(incorrect.correct,false);
  assert.equal(incorrect.feedback,'先核对 push 的实参');
  const correct=await study('predict',{id:oldId,revision:original.revision,answer:'1'});
  assert.equal(correct.index,2);
  assert.equal(correct.feedback,question.explanation);
  const revised=await study('read',{id:newId,revision:0});
  assert.equal(revised.question.prompt,latestQuestion.prompt);
  assert.equal((await study('predict',{id:newId,revision:revised.revision,answer:'2'})).feedback,latestQuestion.explanation);

  const codePlan={title:'两项验收分别配置',steps:[
    {kind:'code',title:'对回调用',concept:'按调用 ID 匹配',checkId:'batch',starter:'fn batch_draft() {}'},
    {kind:'code',title:'恢复待办',concept:'会话恢复',checkId:'replay',starter:'fn replay_draft() {}'}
  ]};
  await ask('publish',{plan:{...codePlan,steps:[{...codePlan.steps[0],checkId:'unknown'}]}},400);
  assert.equal((await ask('try-code',{checkId:'batch',code:'correct solution'})).outcome,'passed');
  assert.equal((await ask('try-code',{checkId:'batch',code:'broken solution'})).outcome,'failed');
  await learn('try-code',{checkId:'batch',code:'correct solution'},403);
  const codeVersion=(await ask('publish',{plan:codePlan})).versions[0].number;
  const codeId=await claim(codeVersion);
  let task=await study('open',{id:codeId});
  assert.equal(task.code,codePlan.steps[0].starter);
  assert.equal(task.plan.steps[1].title,undefined);
  assert.ok(!JSON.stringify(task).includes(codePlan.steps[1].starter));
  task=await study('save-code',{id:codeId,revision:task.revision,code:'my batch draft'});
  assert.equal((await study('open',{id:codeId})).code,'my batch draft');
  task=await study('run',{id:codeId,revision:task.revision,code:'correct solution',checkId:'loop'});
  assert.equal(checks.at(-1).lab,'batch');
  assert.equal(task.index,1);
  assert.equal(task.code,codePlan.steps[1].starter);
  assert.equal(task.result,undefined);
  task=await study('run',{id:codeId,revision:task.revision,code:'broken solution'});
  assert.equal(checks.at(-1).lab,'replay');
  assert.equal(task.index,1);
  assert.equal(task.result.outcome,'failed');
  assert.equal((await study('run',{id:codeId,revision:task.revision,code:'correct solution'})).index,2);

  const concept='调用 ID',brief='学生会 Vec，重点练习乱序结果。';
  await learn('prep-generate',{concept,brief,count:2},403);
  assert.equal(prompts.length,0);
  await ask('prep-preference',{preferences:'优先小型例子'});
  const firstBatch=await ask('prep-generate',{concept,brief,count:2});
  assert.equal(firstBatch.batch.length,2);
  const [picked]=firstBatch.batch;
  assert.match(picked.comparison,/适合/);
  assert.match(picked.practice.example,/输入.*输出/);
  assert.deepEqual(prompts[0],{concept,brief,count:2});
  assert.equal(picked.practice.checkId,undefined);
  await ask('prep-favorite',{id:picked.id,favorite:true});
  const secondBatch=await ask('prep-generate',{concept,brief,count:2});
  assert.equal(secondBatch.favorites[0].id,picked.id);
  assert.deepEqual(prompts[1],{concept,brief,count:2});
  assert.equal((await ask('prep')).request.concept,concept);
  missingTask=true;
  await ask('prep-generate',{concept,brief,count:2},502);
  assert.deepEqual((await ask('prep')).batch,secondBatch.batch);
  missingTask=false;
  missingExample=true;
  await ask('prep-generate',{concept,brief,count:2},502);
  assert.deepEqual((await ask('prep')).batch,secondBatch.batch);
  missingExample=false;
  repeatComparison=true;
  await ask('prep-generate',{concept,brief,count:2},502);
  assert.deepEqual((await ask('prep')).batch,secondBatch.batch);
  const prepped={title:'AI 候选经教师改写',steps:[{kind:'code',title:'教师重写题面',text:'关注请求顺序',
    checkId:'batch',origin:{id:picked.id,role:'transfer',skillVersion:'wrong'}}]};
  const savedPrep=await ask('save',{plan:prepped});
  assert.equal(savedPrep.plan.steps[0].origin.skillVersion,'course-prep-v4');
  assert.equal(savedPrep.plan.steps[0].title,'教师重写题面');
  const number=(await ask('publish',{plan:prepped})).versions[0].number;
  const aiId=await claim(number);
  const aiTask=await study('open',{id:aiId});
  assert.equal(aiTask.plan.steps[0].title,'教师重写题面');
  assert.equal(aiTask.plan.steps[0].origin,undefined);
  const manual={title:'人工验收课程',steps:[{kind:'manual',title:picked.practice.title,
    text:picked.practice.instructions,knowledge:'先区分行首匹配与包含匹配。',role:'practice',criteria:picked.practice.acceptance+'，并说明文件缺失时的行为。'}]};
  await ask('publish',{plan:{...manual,steps:[{...manual.steps[0],criteria:''}]}},400);
  const noPrompt=await ask('publish',{plan:{...manual,steps:[{...manual.steps[0],text:'  '}]}},400);
  assert.match(noPrompt.error,/题面/);
  const manualVersion=(await ask('publish',{plan:manual})).versions[0].number;
  const manualId=await claim(manualVersion);
  let manualTask=await study('open',{id:manualId});
  assert.equal(manualTask.criteria,manual.steps[0].criteria);
  assert.equal(manualTask.plan.steps[0].text,manual.steps[0].text);
  assert.equal(manualTask.plan.steps[0].knowledge,manual.steps[0].knowledge);
  await study('run',{id:manualId,revision:manualTask.revision,code:'correct solution'},409);
  manualTask=await study('manual',{id:manualId,revision:manualTask.revision,response:'首次提交'});
  assert.equal(manualTask.index,0);
  assert.equal(manualTask.submission.status,'pending');
  await study('manual',{id:manualId,revision:manualTask.revision,response:'重复提交'},409);
  const review=(await ask('teacher')).reviews.find(item=>item.id===manualId);
  assert.equal(review.response,'首次提交');
  assert.equal(review.criteria,manual.steps[0].criteria);
  await ask('review-manual',{id:manualId,revision:review.revision,decision:'revise'},400);
  await ask('review-manual',{id:manualId,revision:review.revision,decision:'revise',feedback:'请补充缺失文件的处理。'});
  manualTask=await study('open',{id:manualId});
  assert.equal(manualTask.submission.feedback,'请补充缺失文件的处理。');
  manualTask=await study('manual',{id:manualId,revision:manualTask.revision,response:'已补充错误处理'});
  await ask('review-manual',{id:manualId,revision:review.revision,decision:'passed'},409);
  await ask('review-manual',{id:manualId,revision:manualTask.revision,decision:'passed'});
  assert.equal((await study('open',{id:manualId})).index,1);

  const loaded=(await ask('edit-version',{version:manualVersion})).plan;
  assert.equal(loaded.steps[0].criteria,manual.steps[0].criteria);
  await learn('edit-version',{version:manualVersion},403);
  const archived=await ask('archive-version',{version:manualVersion});
  assert.equal(archived.versions.find(item=>item.number===manualVersion).status,'archived');
  await learn('claim',{courseId:ownCourseId(manualVersion)},409);
  const deleted=await ask('delete-version',{version:manualVersion});
  assert.equal(deleted.versions.find(item=>item.number===manualVersion).status,'deleted');
  await ask('edit-version',{version:manualVersion},409);
  await learn('claim',{courseId:ownCourseId(manualVersion)},409);
  assert.equal((await study('open',{id:manualId})).index,1);
  const revisedManual=await ask('publish',{plan:{...loaded,title:'人工验收课程修订版',
    steps:[{...loaded.steps[0],role:'transfer'}]}});
  assert.equal(revisedManual.plan.steps[0].knowledge,undefined);
  assert.ok(revisedManual.publishedVersion>manualVersion);
  let restored=await ask('restore-version',{version:manualVersion});
  assert.equal(restored.versions.find(item=>item.number===manualVersion).status,'archived');
  restored=await ask('restore-version',{version:manualVersion});
  assert.equal(restored.versions.find(item=>item.number===manualVersion).status,'published');

  const criteria='能筛出行首 ERROR\n文件缺失时给出提示';
  const branchPlan={title:'带条件补练的练习',steps:[{kind:'manual',title:'筛选日志',text:'提交筛选程序',
    criteria,codeExample:'INFO started',remediation:{title:'处理文件缺失',text:'提交最小错误处理示例',
      criteria:'可读的错误提示',trigger:'文件缺失时给出提示'}}]};
  await ask('publish',{plan:{...branchPlan,steps:[{...branchPlan.steps[0],
    remediation:{...branchPlan.steps[0].remediation,trigger:'不存在的条件'}}]}},400);
  const branchVersion=(await ask('publish',{plan:branchPlan})).publishedVersion;
  const branchId=await claim(branchVersion);
  let branchTask=await study('open',{id:branchId});
  assert.equal(branchTask.plan.steps[0].criteria,criteria);
  assert.equal(branchTask.plan.steps[0].codeExample,'INFO started');
  const submitBranch=async response=>study('manual',{id:branchId,revision:branchTask.revision,response});
  const reviewBranch=async (decision,extra={})=>ask('review-manual',{id:branchId,revision:branchTask.revision,decision,...extra});
  branchTask=await submitBranch('第一次提交');
  await ask('review-manual',{id:branchId,revision:branchTask.revision,decision:'passed',failed:[1]},400);
  await reviewBranch('revise',{failed:[0],feedback:'请检查行首匹配。'});
  branchTask=await study('open',{id:branchId});
  assert.equal(branchTask.inRemediation,false);
  branchTask=await submitBranch('修复筛选方式');
  await reviewBranch('revise',{failed:[1],feedback:'请处理文件缺失。'});
  branchTask=await study('open',{id:branchId});
  assert.equal(branchTask.inRemediation,true);
  assert.equal(branchTask.plan.steps[0].title,'处理文件缺失');
  assert.equal(branchTask.criteria,'可读的错误提示');
  branchTask=await submitBranch('补练作品');
  await reviewBranch('passed');
  branchTask=await study('open',{id:branchId});
  assert.equal(branchTask.inRemediation,false);
  assert.equal(branchTask.index,0);
  assert.equal(branchTask.submission.response,'修复筛选方式');
  branchTask=await submitBranch('修复后的原题作品');
  await reviewBranch('passed');
  assert.equal((await study('open',{id:branchId})).index,1);

  const card={kind:'manual',activity:'debug',title:'修复日志筛选',text:'提交修复后的程序',criteria:'私有旧规则',language:'Rust',codeExample:'if line.includes("ERROR")',knowledge:'区分行首与包含匹配'};
  await learn('draft-field',{card,target:'criteria'},403);
  const oldDraft=(await ask('teacher')).plan;
  const drafted=await ask('draft-field',{card,target:'criteria',brief:'只给一个可观察条件'});
  assert.equal(drafted.value,'只保留行首匹配的日志。');
  assert.deepEqual(fieldPrompts[0],{target:'criteria',card:{kind:'manual',activity:'debug',
    title:card.title,text:card.text,language:'Rust',codeExample:card.codeExample,knowledge:card.knowledge},brief:'只给一个可观察条件'});
  const generatedPrediction=await ask('draft-field',{target:'prediction',card:{kind:'predict',title:'预测输出'},
    brief:'根据引用代码出一道预测题',reference:{title:card.title,codeExample:'ERROR one\nINFO ERROR two'}});
  assert.equal(generatedPrediction.value.answer,'1');
  assert.equal(fieldPrompts[1].reference.codeExample,'ERROR one\nINFO ERROR two');
  await ask('draft-field',{card:{...card,activity:'transfer'},target:'codeExample'},400);
  assert.deepEqual((await ask('teacher')).plan,oldDraft);

  const intent='教学生用 Rust 读取记录并按分数倒序输出。';
  await learn('draft-lesson',{intent},403);
  const draftLesson=await ask('draft-lesson',{intent});
  assert.equal(draftLesson.plan.title,'Rust 记录排序');
  assert.equal(draftLesson.plan.runtimeScope,'rust');
  assert.equal(draftLesson.plan.steps[0].language,'Rust');
  assert.match(draftLesson.plan.steps[0].reference,/teacher-reference-sort/);
  assert.match(draftLesson.plan.steps[0].incorrect,/teacher-counterexample-sort/);
  assert.equal(draftLesson.plan.steps[0].knowledge,'分数字段按整数比较');
  assert.deepEqual(draftLesson.review,['确认同分顺序']);
  assert.deepEqual((await ask('teacher')).plan,oldDraft);
  const draftCases=draftLesson.plan.steps[0].cases;
  const trial=await ask('trial-cases',{cases:JSON.stringify(draftCases),reference:['20 11 2'],incorrect:['2 20 11']});
  assert.equal(trial.verified,true);
  assert.equal((await ask('trial-cases',{cases:draftCases,reference:['20 11 2'],incorrect:['20 11 2']})).verified,false);
  const draftedVersion=(await ask('publish',{plan:draftLesson.plan})).publishedVersion;
  const draftedId=await claim(draftedVersion);
  let draftedTask=await study('open',{id:draftedId});
  assert.deepEqual(draftedTask.cases,[{name:'排序',input:'2 11 20'}]);
  await study('manual',{id:draftedId,revision:draftedTask.revision,response:'Rust 代码',outputs:[]},400);
  draftedTask=await study('manual',{id:draftedId,revision:draftedTask.revision,response:'Rust 代码',outputs:['2 20 11']});
  assert.equal(draftedTask.index,0);
  assert.equal(draftedTask.submission.status,'pending');
  assert.deepEqual(draftedTask.submission.checks,[{name:'排序',passed:false}]);
  assert.deepEqual((await ask('teacher')).reviews.find(item=>item.id===draftedId).checks,draftedTask.submission.checks);

  const filesPlan={...draftLesson.plan,steps:[{...draftLesson.plan.steps[0],casesMode:'rust-files'}]};
  const previewRun=await ask('preview-rust-files',{cases:draftCases,reference:'reference'});
  assert.equal(previewRun.checks[0].passed,true);
  await study('preview-rust-files',{cases:draftCases,reference:'reference'},403);
  const fileTrial=await ask('trial-rust-files',{cases:draftCases,reference:'reference',incorrect:'lexical sort'});
  assert.equal(fileTrial.verified,true);
  assert.equal(fileTrial.incorrect[0].reason,'文件内容不匹配');
  const filesVersion=(await ask('publish',{plan:filesPlan})).publishedVersion;
  const filesId=await claim(filesVersion);
  let filesTask=await study('open',{id:filesId});
  assert.equal(filesTask.casesMode,'rust-files');
  assert.match(filesTask.starter,/starter-sort/);
  assert.doesNotMatch(JSON.stringify(filesTask),/teacher-reference-sort|teacher-counterexample-sort/);
  await study('manual',{id:filesId,revision:filesTask.revision,response:'reference'},400);
  filesTask=await study('try-rust-files',{id:filesId,revision:filesTask.revision,response:'lexical sort'});
  assert.equal(filesTask.submission,undefined);
  assert.deepEqual(filesTask.fileDraft.checks,fileTrial.incorrect);
  assert.ok(!(await ask('teacher')).reviews.some(item=>item.id===filesId));
  filesTask=await study('save-rust-files',{id:filesId,revision:filesTask.revision,response:'reference'});
  assert.equal(filesTask.fileDraft.checks,undefined);
  assert.equal((await study('open',{id:filesId})).fileDraft.response,'reference');
  filesTask=await study('run-rust-files',{id:filesId,revision:filesTask.revision,response:'lexical sort'});
  assert.equal(filesTask.index,0);
  assert.deepEqual(filesTask.submission.checks,fileTrial.incorrect);
  await study('run-rust-files',{id:filesId,revision:filesTask.revision,response:'reference'},409);

  const editableDraft={title:'只讲解的课',intent:'我想先讲文件读写',steps:[{kind:'read',title:'读文件',text:'示例'}]};
  const savedLecture=await ask('save',{plan:editableDraft});
  const emptyDraft=await ask('save',{plan:{...editableDraft,title:'',steps:[]}});
  assert.equal(emptyDraft.draftUndoCount,savedLecture.draftUndoCount+1);
  assert.deepEqual((await ask('teacher')).plan.steps,[]);
  assert.equal((await ask('teacher')).plan.intent,editableDraft.intent);
  const sameDraft=await ask('save',{plan:emptyDraft.plan});
  assert.equal(sameDraft.draftUndoCount,emptyDraft.draftUndoCount);
  await ask('publish',{plan:emptyDraft.plan},400);
  const undoneOnce=await ask('undo-draft');
  assert.deepEqual(undoneOnce.plan,savedLecture.plan);
  const undoneTwice=await ask('undo-draft');
  assert.notEqual(undoneTwice.plan.title,savedLecture.plan.title);
  assert.equal((await study('open',{id:filesId})).submission.status,'pending');
  const incomplete={title:'',steps:[{kind:'manual',title:'',cases:'[{"name":'}]};
  assert.equal((await ask('save',{plan:incomplete})).plan.steps[0].cases,'[{"name":');
  await ask('publish',{plan:incomplete},400);

  const javaPlan={title:'Java 在线练习',steps:[{kind:'manual',title:'输出一行',text:'写一个 Java 程序',
    criteria:'输出一行文本',casesMode:'program',runtime:'java'}]};
  const javaPreview=await ask('preview-program',{runtime:'java',reference:'public class Museum {}'});
  assert.equal(javaPreview.checks[0].actual,'java:');
  const javaTrial=await ask('trial-program',{runtime:'java',reference:'public class Museum {}',
    incorrect:'public class Museum {}',cases:[{name:'测试输出',input:'',expected:'java:'}]});
  assert.equal(javaTrial.reference[0].actual,'java:');
  assert.equal(javaTrial.verified,false);
  const javaVersion=(await ask('publish',{plan:javaPlan})).publishedVersion;
  const javaId=await claim(javaVersion);
  let javaTask=await study('open',{id:javaId});
  assert.equal(javaTask.runtime.filename,'Museum.java');
  assert.equal(javaTask.cases[0].name,'运行程序');
  javaTask=await study('try-rust-files',{id:javaId,revision:javaTask.revision,response:'public class Museum {}'});
  assert.equal(javaTask.fileDraft.checks[0].actual,'java:');
  assert.equal(javaTask.submission,undefined);
  assert.equal(javaTask.coachAvailable,true);
  const coachInput={id:javaId,revision:javaTask.revision,code:'public class Museum {}'};
  const roadmap=await study('coach-program',{...coachInput,mode:'plan'});
  assert.equal(roadmap.steps.length,5);
  const hint=await study('coach-program',{...coachInput,mode:'step',step:roadmap.steps[4]});
  assert.equal(hint.line,1);
  assert.match((await study('coach-program',{...coachInput,mode:'scaffold'})).scaffold,/TODO/);
  assert.equal((await study('open',{id:javaId})).fileDraft.response,coachInput.code);
  const independent={...javaPlan,title:'Java 独立变式',steps:[{...javaPlan.steps[0],role:'transfer'}]};
  const independentVersion=(await ask('publish',{plan:independent})).publishedVersion;
  const independentId=await claim(independentVersion);
  const independentTask=await study('open',{id:independentId});
  assert.equal(independentTask.coachAvailable,false);
  await study('coach-program',{id:independentId,revision:independentTask.revision,mode:'plan',code:''},403);


  const modules=[{id:'files',title:'读取文件',intent:'用 Rust 读取文件'},{id:'sort',title:'稳定排序',intent:'按分数降序'}];
  const grouped={title:'Rust 文件处理',modules,steps:[
    {kind:'manual',moduleId:'sort',title:'稳定排序',text:'排序并写入文件',criteria:'同分保留顺序'},
    {kind:'manual',moduleId:'files',title:'读取记录',text:'读取文件',criteria:'得到记录'}
  ]};
  await ask('publish',{plan:{...grouped,steps:[{...grouped.steps[0],moduleId:'unknown'}]}},400);
  const grouping=await ask('publish',{plan:grouped});
  assert.deepEqual(grouping.plan.steps.map(step=>step.moduleId),['files','sort']);
  assert.deepEqual(grouping.plan.modules,modules);
  const savedQuestionAsset=(await ask('save-material',{kind:'question',title:'读取素材',steps:[grouped.steps[1]]})).materials[0];
  const savedModuleAsset=(await ask('save-material',{kind:'module',title:'文件素材',steps:grouped.steps})).materials[0];
  assert.equal((await ask('open-material',{id:savedQuestionAsset.id})).steps[0].title,'读取记录');
  assert.equal((await ask('open-material',{id:savedModuleAsset.id})).steps.length,2);
  await study('open-material',{id:savedModuleAsset.id},403);
  const groupedVersion=grouping.publishedVersion;
  await ask('save-route',{title:'文件处理路线',versions:[groupedVersion,groupedVersion]},400);
  await study('save-route',{title:'非教师路线',versions:[groupedVersion]},403);
  const emptyRoute=(await ask('save-route',{title:'文件处理路线',versions:[]})).routes[0];
  assert.deepEqual(emptyRoute.versions,[]);
  await ask('assign-route',{id:emptyRoute.id,students:[student.id]},403);
  const syllabus=await ask('save-route',{id:emptyRoute.id,title:'文件处理路线',versions:[groupedVersion,javaVersion]});
  const route=syllabus.routes[0];
  assert.deepEqual(route.versions,[groupedVersion,javaVersion]);
  const otherCourseVersion=(await secondTeacher('course-studio',{action:'publish',plan:{
    ...grouped, title:'另一位教师的课程'
  }})).publishedVersion;
  const otherRoute=(await secondTeacher('course-studio',{action:'save-route',title:'另一条路线',versions:[otherCourseVersion]})).routes[0];
  const beforeClaim=await study('student');
  const groupedEntry=beforeClaim.availableCourses.find(item=>item.id===ownCourseId(groupedVersion));
  assert.deepEqual(groupedEntry.routes,[{id:route.id,title:route.title}]);
  assert.deepEqual(groupedEntry.questions,['读取记录','稳定排序']);
  assert.equal(groupedEntry.teacher.id,instructor.id);
  assert.equal(groupedEntry.assignmentId,undefined);
  assert.equal(groupedEntry.plan,undefined);
  const otherEntry=beforeClaim.availableCourses.find(item=>item.teacher.id===secondInstructor.id);
  assert.deepEqual(otherEntry.routes,[{id:otherRoute.id,title:otherRoute.title}]);
  const enrolledId=await claim(groupedVersion);
  assert.equal(await claim(groupedVersion),enrolledId);
  const another=await study('claim',{courseId:otherEntry.id});
  assert.equal((await study('open',{id:another.id})).plan.title,'另一位教师的课程');
  const library=await study('student');
  assert.deepEqual(library.routes[0].courses.map(item=>item.version),[groupedVersion,javaVersion]);
  assert.equal(library.assignments.filter(item=>item.version===javaVersion).length,1);
  const groupedId=library.routes[0].courses[0].id;
  let groupedTask=await study('open',{id:groupedId});
  assert.equal(groupedTask.module,'读取文件');
  groupedTask=await study('manual',{id:groupedId,revision:groupedTask.revision,response:'读出记录'});
  await ask('review-manual',{id:groupedId,revision:groupedTask.revision,decision:'passed'});
  assert.equal((await study('open',{id:groupedId})).module,'稳定排序');
  await ask('remove-route',{id:route.id});
  assert.deepEqual((await study('student')).routes.map(item=>item.id),[otherRoute.id]);
  assert.equal((await study('open',{id:groupedId})).module,'稳定排序');

  await ask('purge-version',{version:groupedVersion},409);
  const cleanupRoute=(await ask('save-route',{title:'清理测试路线',versions:[groupedVersion]})).routes[0];
  await ask('delete-version',{version:groupedVersion});
  const purged=await ask('purge-version',{version:groupedVersion});
  assert.ok(!purged.versions.some(item=>item.number===groupedVersion));
  assert.deepEqual(purged.routes.find(item=>item.id===cleanupRoute.id).versions,[]);
  await ask('restore-version',{version:groupedVersion},404);
  assert.equal((await study('open',{id:groupedId})).module,'稳定排序');
  const republished=await ask('publish',{plan:grouped});
  assert.ok(republished.publishedVersion>groupedVersion);

});
