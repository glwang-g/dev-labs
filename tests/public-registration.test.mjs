import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createAccounts} from '../lib/accounts.mjs';
import {onlinePracticeTrack} from '../lib/curriculum.mjs';
import club from '../templates/club-signup/signup.cjs';
import inventory from '../templates/inventory-transfer/store-broken.cjs';

test('public registration opens a bounded account workspace without granting execution',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-public-registration-'));
  process.env.DEVLABS_DATA_DIR=dir;
  const {createServer}=await import('../server.mjs');
  const server=createServer({accountMode:true,publicRegistration:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await fs.rm(dir,{recursive:true,force:true});
  });
  const base='http://127.0.0.1:'+server.address().port;
  const preview=await fetch(base+'/workbench');
  assert.equal(preview.status,200);
  assert.match(await preview.text(),/id="sample"/);
  const previewScript=await fetch(base+'/preview.js');
  assert.equal(previewScript.status,200);
  assert.match(previewScript.headers.get('content-type'),/javascript/);
  assert.equal((await fetch(base+'/preview-visit',{method:'POST'})).status,204);
  const pilot=await fetch(base+'/pilot');
  assert.equal(pilot.status,200);
  assert.match(await pilot.text(),/href="\/workbench"/);
  const register=await fetch(base+'/pilot-access?account=1&mode=register',{redirect:'manual'});
  assert.equal(register.status,302);
  assert.equal(register.headers.get('location'),'/?account=1&mode=register');
  assert.equal((await fetch(base+register.headers.get('location'))).status,200);
  function client(){
    let cookie='', id='';
    return async (route,{body,status=200,override}={})=>{
      const response=await fetch(base+'/api/'+route,{
        method:body?'POST':'GET',
        headers:{cookie,'x-devlabs-account':override||id,'content-type':'application/json'},
        body:body&&JSON.stringify(body)
      });
      const result=await response.json();
      assert.equal(response.status,status,JSON.stringify(result));
      const setCookie=response.headers.get('set-cookie');
      if(setCookie){
        assert.match(setCookie,/HttpOnly; SameSite=Strict;.*Secure/);
        cookie=setCookie.split(';')[0];
        id=result.principal?.id||'';
      }
      return result;
    };
  }
  const first=client(), second=client();
  assert.equal((await first('session')).publicRegistration,true);
  await first('online-practice',{status:401});
  await first('session',{body:{action:'guest'},status:403});
  const create=(request,name)=>request('session',{body:{action:'register',role:'teacher',
    name,email:name+'@example.test',password:'only for test 123'}});
  const registered=await create(first,'one');
  assert.equal(registered.principal.role,'student');
  const old=registered.principal.id;
  await create(second,'two');
  const {exercises,progress,language,area,repairId}=await first('online-practice');
  assert.equal(language,onlinePracticeTrack.language);
  assert.equal(area,onlinePracticeTrack.area);
  assert.deepEqual(exercises.map(item=>item.id),[...onlinePracticeTrack.exerciseIds,repairId]);
  assert.ok(exercises.every(item=>item.concept));
  assert.ok(Object.values(progress).every(item=>!item.passed&&item.cases.every(scenario=>scenario.status==='pending')));
  assert.equal(exercises.find(item=>item.id==='signup-capacity').exampleSource,club.signUp.toString());
  const cancelSource=exercises.find(item=>item.id==='cancel-counterexample').exampleSource;
  assert.ok(cancelSource.includes(club.cancel.toString()));
  assert.match(cancelSource,/function cancelAndPromote\(/);
  const releaseSource=exercises.find(item=>item.id==='release-regression').exampleSource;
  assert.ok(releaseSource.includes(inventory.createInventory.toString()));
  assert.match(releaseSource,/function stockAfterRelease\(/);
  await second('online-practice',{override:old,status:409});
  const body={exercise:'signup-capacity',caseId:'one-seat',prediction:'正式名单'};
  const {attempt,attempts,progress:partial}=await first('online-practice',{body});
  assert.equal(attempt.actual,'候补名单');
  assert.equal(attempt.expected,'正式名单');
  assert.deepEqual(attempt.actualLists,{confirmed:['阿青'],waiting:['小林']});
  assert.equal(attempts.length,1);
  assert.equal(partial.passed,false);
  assert.deepEqual(partial.cases.map(item=>item.status),['passed','pending']);
  assert.equal(partial.takeaway,undefined);
  await first('online-practice',{body});
  assert.deepEqual((await first('online-practice')).attempts.map(item=>item.actualLists),[attempt.actualLists]);
  assert.deepEqual((await second('online-practice')).attempts,[]);
  await first('online-practice',{body:{...body,caseId:'not-a-fixture'},status:400});
  for(const endpoint of ['run','route','file','git','club-project','rust-pi','custom-tasks','inventory-port','ai','export']){
    await first(endpoint,{body:{action:'run',code:'throw new Error()'},status:403});
  }
  await first('session',{body:{action:'logout'}});
  await first('online-practice',{status:401});
  await first('session',{body:{action:'login',email:'one@example.test',password:'only for test 123'}});
  assert.equal((await first('online-practice')).attempts.length,1);
  const full={...body,caseId:'full'};
  const wrong=await first('online-practice',{body:full});
  assert.equal(wrong.progress.passed,false);
  assert.deepEqual(wrong.progress.cases.map(item=>item.status),['passed','retry']);
  const correct=await first('online-practice',{body:{...full,prediction:'候补名单'}});
  assert.equal(correct.progress.passed,true);
  assert.ok(correct.progress.takeaway);
  assert.deepEqual((await first('online-practice')).progress['signup-capacity'],correct.progress);
  const patch={exercise:repairId,caseId:'capacity-suite'};
  await first('online-practice',{body:{...patch,prediction:'<='},status:409});
  for(const [exercise,caseId,prediction] of [
    ['cancel-counterexample','confirmed','递补'],['cancel-counterexample','absent','不递补'],
    ['release-regression','once',12],['release-regression','twice',12]
  ])await first('online-practice',{body:{exercise,caseId,prediction}});
  await first('online-practice',{body:{...patch,prediction:'custom code'},status:400});
  const rejectedRepair=await first('online-practice',{body:{...patch,prediction:'==='}});
  assert.equal(rejectedRepair.progress.passed,false);
  assert.deepEqual(rejectedRepair.attempt.checks.map(check=>check.actual===check.expected),[false,true,true]);
  const verifiedRepair=await first('online-practice',{body:{...patch,prediction:'<='}});
  assert.equal(verifiedRepair.progress.passed,true);
  assert.ok(verifiedRepair.attempt.checks.every(check=>check.actual===check.expected));
  assert.deepEqual((await first('online-practice')).progress[repairId],verifiedRepair.progress);
  const script=await fetch(base+'/online-workbench.js');
  assert.equal(script.status,200);

  const credentials=name=>({name,email:name+'@example.test',password:'only for test 123'});
  const database=createAccounts(path.join(dir,'accounts.sqlite'));
  try {
    await assert.rejects(database.bootstrapAdmin(credentials('one')),error=>error.status===409);
    const admin=await database.bootstrapAdmin(credentials('manager'));
    assert.equal(admin.role,'admin');
    await assert.rejects(database.bootstrapAdmin(credentials('second-manager')),error=>error.status===409);
    assert.deepEqual(database.teachers(),[]);
    await client()('admin/teachers',{status:401});
    await first('admin/teachers',{override:admin.id,status:403});
    await first('admin/teachers',{body:credentials('blocked'),status:403});
    const signed=client();
    assert.equal((await signed('session',{body:{action:'login',...credentials('manager')}})).principal.role,'admin');
    await signed('admin/teachers',{override:old,status:409});
    await signed('online-practice',{status:403});
    await signed('relationships',{body:{action:'request',email:'one@example.test'},status:403});
    const created=await signed('admin/teachers',{body:{...credentials('new-teacher'),role:'admin'},status:201});
    assert.equal(created.teacher.role,'teacher');
    assert.equal(created.teacher.password,undefined);
    assert.equal(created.teacher.secret,undefined);
    assert.deepEqual((await first('session')).teachers,[{id:created.teacher.id,name:'new-teacher'}]);
    await first('relationships',{body:{action:'request',teacherId:admin.id},status:404});
    const teacher=client();
    assert.equal((await teacher('session',{body:{action:'login',...credentials('new-teacher')}})).principal.role,'teacher');
    await teacher('admin/teachers',{body:credentials('also-blocked'),status:403});
    await signed('admin/teachers',{body:credentials('new-teacher'),status:409});
    assert.equal((await signed('admin/teachers')).teachers.length,1);
  }finally{database.close();}
});
