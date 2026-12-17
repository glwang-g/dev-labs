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
  await learner('session',{action:'register',...credentials('learner')});
  const student=(await other('session',{action:'register',...credentials('other')})).principal;
  const ask=async (action,fields={},status)=>teacher('course-studio',{action,...fields},status);
  const learn=async (action,fields={},status)=>learner('course-studio',{action,...fields},status);
  const initial=await ask('teacher');
  await ask('publish',{plan:initial.plan,student:student.id},403);
  await learn('teacher',{},403);
  const relation=(await learner('relationships',{action:'request',teacherId:instructor.id})).relationships[0];
  await teacher('relationships',{action:'accept',id:relation.id});
  const bound=(await ask('teacher')).learners[0];
  const first=(await ask('publish',{plan:initial.plan,student:bound.id})).progress[0];
  await ask('publish',{plan:initial.plan,student:bound.id});
  assert.equal((await learn('student')).assignments.length,1);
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
  const final=(await ask('teacher')).progress[0];
  assert.equal(final.done,final.total);
  await teacher('relationships',{action:'end',id:relation.id});
  assert.deepEqual((await ask('teacher')).progress,[]);
  assert.equal((await learn('open',{id:first.id})).index,3);
});
