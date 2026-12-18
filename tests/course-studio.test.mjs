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
  const server=createServer({accountMode:true,publicRegistration:true,rustVerifier:async(lab,code)=>{
    checks.push({lab,code});
    return {outcome:code==='correct solution'?'passed':'failed',output:'test output'};
  }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    await fs.rm(dir,{recursive:true,force:true});
  });
  const origin='http://127.0.0.1:'+server.address().port;
  const credentials=name=>({name,email:name+'@example.test',password:'only for test 123'});
  const db=createAccounts(path.join(dir,'accounts.sqlite'));
  await db.add(credentials('teacher'),'teacher');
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
  const teacher=client(), learner=client(), other=client();
  const instructor=(await teacher('session',{action:'login',...credentials('teacher')})).principal;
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
  await ask('assign',{version,students:[student.id]},403);
  await learn('teacher',{},403);
  const relation=(await learner('relationships',{action:'request',teacherId:instructor.id})).relationships[0];
  await teacher('relationships',{action:'accept',id:relation.id});
  await ask('assign',{version,students:[firstStudent.id,student.id]},403);
  assert.deepEqual((await learn('student')).assignments,[]);
  const otherRelation=(await other('relationships',{action:'request',teacherId:instructor.id})).relationships
    .find(item=>item.student===student.id);
  await teacher('relationships',{action:'accept',id:otherRelation.id});
  const assigned=await ask('assign',{version,students:[firstStudent.id,student.id]});
  assert.equal(assigned.progress.length,2);
  const first=assigned.progress.find(item=>item.student===firstStudent.id);
  await ask('assign',{version,students:[firstStudent.id,student.id]});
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
  assert.deepEqual((await ask('teacher')).progress.map(item=>item.student),[student.id]);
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
  const both=await ask('assign',{version:oldVersion,students:[student.id]});
  const oldId=both.progress.find(item=>item.version===oldVersion).id;
  const latest=await ask('assign',{version:newVersion,students:[student.id]});
  const newId=latest.progress.find(item=>item.version===newVersion).id;
  const study=(action,fields)=>other('course-studio',{action,...fields});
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
});
