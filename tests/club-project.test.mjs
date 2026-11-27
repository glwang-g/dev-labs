import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {handleClubChallenge} from '../lib/club-challenge.mjs';
import {clubPilotSummary} from '../lib/club-pilot.mjs';

test('club project carries a visible fix and a student regression into a real Git delivery', async () => {
  const outer = await fs.mkdtemp(path.join(os.tmpdir(), 'devlabs-club-'));
  const directory = path.join(outer, 'learner');
  const existingClub = path.join(directory, 'club-signup');
  const starter = await fs.readFile(new URL('../templates/club-signup/signup.cjs', import.meta.url), 'utf8');
  const oldDraft = starter + '\n// 以前保存的草稿\n';
  await fs.mkdir(existingClub, { recursive: true });
  await fs.writeFile(path.join(existingClub, 'signup.cjs'), oldDraft);
  process.env.DEVLABS_DATA_DIR = directory;
  const { createServer, initialize, command } = await import('../server.mjs');
  const git = async (cwd, ...args) => {
    const result = await command('git', args, { cwd });
    assert.equal(result.code, 0, result.output);
    return result.output;
  };
  await git(outer, 'init');
  await git(outer, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-m', 'outer baseline');
  await fs.writeFile(path.join(outer, 'staged.txt'), 'keep staged');
  await git(outer, 'add', 'staged.txt');
  const outerHead = await git(outer, 'rev-parse', 'HEAD');
  const outerStaged = await git(outer, 'diff', '--cached');
  await initialize();
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/club-project';
  const api = async (action, values = {}, status = 200) => {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...values })
    });
    const value = await response.json();
    assert.equal(response.status, status, value.error);
    return value;
  };
  try {
    const base = new URL(endpoint).origin;
    async function pilotPost(name, body) {
      const response = await fetch(base+'/api/'+name,{
        method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)
      });
      const data = await response.json();
      assert.equal(response.status,200,data.error);
      return data;
    }
    const {session} = await pilotPost('club-pilot-sessions',{action:'create',title:'本机试教',learners:['local']});
    await pilotPost('club-pilot',{sessionId:session.id,blocker:'boundary',second:'unobserved',help:'none',transfer:'unobserved',note:'首次运行'});
    const initial = await api('open');
    await api('challenge-start',{},400);
    const cwd = initial.directory;
    assert.equal((await git(cwd, 'rev-parse', '--show-toplevel')).trim(), cwd);
    assert.equal(initial.code, oldDraft);
    assert.equal(await git(cwd, 'show', 'HEAD:signup.cjs'), starter);
    const orderPath = path.join(directory, 'order-service', 'app.cjs');
    const orderSource = await fs.readFile(orderPath, 'utf8');
    assert.deepEqual(initial.preview.confirmed, ['阿青']);
    await api('deliver', { step: 0, code: 'bad' }, 400);
    assert.equal((await api('hint', { step: 0 })).hints[0], 1);
    assert.equal((await api('hint', { step: 0 })).hints[0], 2);
    const failed = await api('signup', { step: 0 });
    assert.deepEqual(failed.preview.waiting, ['小林']);
    assert.equal(failed.signupPreviewed, true);
    assert.deepEqual(failed.result.checks[0].input, [{ capacity: 2, confirmed: ['阿青'], waiting: [] }, '小林']);
    assert.equal((await api('next', { step: 0 })).step, 0);
    const firstFix = initial.code.replace('+ 1 <', '+ 1 <=');
    const hardcodedName = firstFix.replaceAll(', name]', ", '小林']");
    const misleading = await api('signup', { step: 0, code: hardcodedName });
    assert.equal(misleading.result.checks[0].passed, true);
    assert.deepEqual(misleading.result.checks.slice(1).map(check => check.passed), [false, false]);
    const first = await api('signup', { step: 0, code: firstFix });
    assert.deepEqual(first.preview.confirmed, ['阿青', '小林']);
    assert.equal(first.result.passed, true);
    const fromEditor = firstFix + '\n// saved from an external editor';
    await fs.writeFile(path.join(cwd, 'signup.cjs'), fromEditor);
    const rejected = await api('save', { step: 0, baseCode: firstFix, code: firstFix + '\n// stale browser edit' }, 400);
    assert.match(rejected.error, /已在别处修改/);
    const reopened = await api('open');
    assert.equal(reopened.code, fromEditor);
    assert.equal(reopened.result, null);
    assert.ok(reopened.observations.some(entry => entry.action === 'signup' && entry.outcome === 'passed'));
    assert.equal((await api('signup', { step: 0, baseCode: fromEditor, code: firstFix })).result.passed, true);
    const startSecond = { step: 0, requestId: crypto.randomUUID() };
    const second = await api('next', startSecond);
    assert.equal(second.step, 1);
    assert.equal(second.transitionReceipts, undefined);
    assert.equal((await api('next', startSecond)).observations.length, second.observations.length);
    await api('next', { ...startSecond, code: 'changed after receipt' }, 400);
    assert.equal(second.directory, initial.directory);
    assert.equal(second.code, firstFix);
    assert.ok(Date.parse(second.secondStartedAt) >= Date.parse(second.signupPassedAt));
    assert.equal((await api('trial', { step: 1 })).observations.at(-1).outcome, 'invalid-input');
    await api('next', { step: 1 }, 400);
    const form = { confirmed: '甲，乙', waiting: '丙，丁', cancelName: '乙', expectedConfirmed: '甲，丙', expectedWaiting: '丁' };
    const wrong = await api('trial', { step: 1, form: { ...form, expectedConfirmed: '甲' } });
    assert.equal(wrong.trial.expectedValid, false);
    assert.equal(wrong.regression, undefined);
    const trial = await api('trial', { step: 1, form });
    assert.equal(trial.trial.retained, true);
    assert.deepEqual(trial.trial.baseline.confirmed, ['甲']);
    assert.equal(trial.trial.passed, false);
    assert.equal((await api('next', { step: 1 })).step, 1);
    const fixed = firstFix.replace(/function cancel\([\s\S]*?(?=if \(typeof module)/, `function cancel(event, name) {
  const confirmed = event.confirmed.filter(person => person !== name);
  const waiting = [...event.waiting];
  if (confirmed.length !== event.confirmed.length && waiting.length) confirmed.push(waiting.shift());
  return { ...event, confirmed, waiting };
}
\n`);
    await api('save', { step: 1, code: fixed, form });
    await initialize();
    const resumed = await api('open');
    assert.equal(resumed.step, 1);
    assert.equal(resumed.code, fixed);
    assert.deepEqual(resumed.form, form);
    assert.ok(resumed.observations.some(entry => entry.outcome === 'wrong-expectation'));
    assert.ok(resumed.observations.some(entry => entry.outcome === 'reproduced'));
    assert.equal(resumed.hints[0], 2);
    const wrongSignup = fixed.replace('+ 1 <=', '+ 1 ===');
    const wrongBuiltIn = await api('validate', { step: 1, code: wrongSignup });
    assert.deepEqual(wrongBuiltIn.result.checks.filter(check => !check.passed).map(check => check.name), ['还有多个名额']);
    assert.notEqual((await command(process.execPath, ['check.cjs'], { cwd })).code, 0);
    assert.equal((await api('validate', { step: 1, code: fixed })).result.passed, true);
    const newForm = { ...form, waiting: '丁，丙', expectedConfirmed: '甲，丁', expectedWaiting: '丙' };
    const changed = await api('save', { step: 1, form: newForm });
    assert.equal(changed.trial, null);
    assert.equal(changed.result.passed, true);
    assert.deepEqual(changed.regression.expected.waiting, ['丁']);
    const staleForm = await api('trial', { step: 1, baseForm: form, form, code: fixed + '\n// stale tab' }, 400);
    assert.match(staleForm.error, /反例表单已在别处修改/);
    assert.equal((await api('open')).code, fixed);
    assert.deepEqual((await api('open')).form, newForm);
    const replacement = await api('trial', { step: 1, form: newForm });
    assert.equal(replacement.trial.retained, true);
    assert.equal(replacement.result, null);
    assert.deepEqual(replacement.regression.expected.waiting, ['丙']);
    assert.equal((await api('next', { step: 1 })).step, 2);
    assert.match((await api('diff', { step: 2 })).diff, /regression\.json/);
    const regressionPath = path.join(cwd, 'regression.json');
    const canonicalRegression = await fs.readFile(regressionPath, 'utf8');
    await fs.unlink(regressionPath);
    assert.equal((await api('open')).regressionIssue, 'missing');
    await api('validate', { step: 2 }, 400);
    const regenerated = await api('restore-regression', { step: 2 });
    assert.equal(regenerated.regressionIssue, null);
    assert.equal(regenerated.regressionBackup, undefined);
    assert.equal(await fs.readFile(regressionPath, 'utf8'), canonicalRegression);
    for (const [contents, issue] of [['{', 'invalid'], ['{"external":true}', 'changed']]) {
      await fs.writeFile(regressionPath, contents);
      assert.equal((await api('open')).regressionIssue, issue);
      assert.equal(await fs.readFile(regressionPath, 'utf8'), contents);
      const restoredRegression = await api('restore-regression', { step: 2 });
      assert.equal(restoredRegression.regressionIssue, null);
      assert.equal(path.dirname(restoredRegression.regressionBackup), path.join(path.dirname(cwd), 'club-regression-backups'));
      assert.equal(await fs.readFile(restoredRegression.regressionBackup, 'utf8'), contents);
      assert.equal(await fs.readFile(regressionPath, 'utf8'), canonicalRegression);
    }
    const delivery = { summary: '修复报名边界和候补递补', reproduction: '用满员活动取消乙并核对丙转正。' };
    await api('save', { step: 2, form: delivery });
    assert.deepEqual((await api('open')).deliveryDraft, delivery);
    const oldDelivery = { summary: '', reproduction: '' };
    const staleDelivery = await api('deliver', { step: 2, baseForm: oldDelivery, form: oldDelivery }, 400);
    assert.match(staleDelivery.error, /交付说明已在别处修改/);
    assert.deepEqual((await api('open')).deliveryDraft, delivery);
    await fs.writeFile(path.join(cwd, 'signup.cjs'), fixed.replace('module.exports = { signUp, cancel }', 'module.exports = {}'));
    const missingExports = await api('deliver', { step: 2, ...delivery });
    assert.equal(missingExports.step, 2);
    assert.equal(missingExports.result.checks.at(-1).name, '仓库中的 node check.cjs');
    assert.equal(missingExports.result.checks.at(-1).passed, false);
    await fs.writeFile(path.join(cwd, 'signup.cjs'), fixed);
    await fs.writeFile(path.join(cwd, 'notes.txt'), 'keep this separate');
    await git(cwd, 'add', 'notes.txt');
    const submitDelivery = { step: 2, ...delivery, requestId: crypto.randomUUID() };
    const delivered = await api('deliver', submitDelivery);
    assert.equal(delivered.step, 3);
    assert.match(delivered.commit, /^[a-f0-9]+$/);
    await initialize();
    const retry = await api('deliver', submitDelivery);
    assert.equal(retry.step, 3);
    assert.equal(retry.commit, delivered.commit);
    assert.equal(retry.observations.length, delivered.observations.length);
    await api('deliver', { ...submitDelivery, summary: '不同的提交内容' }, 400);
    assert.equal((await git(cwd, 'rev-list', '--count', 'HEAD')).trim(), '2');
    assert.equal(await git(cwd, 'status', '--porcelain'), 'A  notes.txt\n');
    assert.match(await git(cwd, 'show', '--name-only', '--format=', 'HEAD'), /DELIVERY\.md/);
    assert.equal(await git(outer, 'rev-parse', 'HEAD'), outerHead);
    assert.equal(await git(outer, 'diff', '--cached'), outerStaged);
    assert.equal((await command(process.execPath, ['check.cjs'], { cwd })).code, 0);
    assert.equal(await fs.readFile(orderPath, 'utf8'), orderSource);
    const started = await api('challenge-start');
    assert.equal(started.commit,delivered.commit);
    assert.equal(started.challenge.source,undefined);
    await api('challenge-check',{},400);
    const variantForm = {confirmed:'甲',waiting:'乙，丙，丁',cancelName:'丙',expectedConfirmed:'甲',expectedWaiting:'乙，丁'};
    const mistaken = await api('challenge-counterexample',{form:{...variantForm,expectedWaiting:'丙，丁'}});
    assert.equal(mistaken.challenge.result,'wrong-expectation');
    assert.equal(mistaken.challenge.hasCounterexample,false);
    const prepared = await api('challenge-counterexample',{form:variantForm});
    assert.equal(prepared.challenge.hasCounterexample,true);
    const candidate = 'function cancelWaiting(activity, name) { return { ...activity, waiting: activity.waiting.filter(person => person !== name) }; }';
    const wrongPrograms = [
      candidate.replace('waiting: activity.waiting.filter', 'confirmed: [], waiting: activity.waiting.filter'),
      candidate.replace('person !== name)', 'person !== name).reverse()')
    ];
    for (const code of wrongPrograms) assert.equal((await api('challenge-check',{code})).challenge.result,'variant-failed');
    assert.equal((await api('challenge-check',{code:candidate+'\nsignUp=()=>null;'})).challenge.result,'regression-failed');
    const syntax=(await api('challenge-check',{code:'function cancelWaiting(activity) {\n  const = 1;\n}'})).challenge;
    assert.equal(syntax.result,'syntax-error');
    assert.equal(syntax.location.line,2);
    const runtime=(await api('challenge-check',{code:'function cancelWaiting(activity) {\n  return missingValue;\n}'})).challenge;
    assert.equal(runtime.result,'code-error');
    assert.equal(runtime.location.line,2);
    assert.ok(runtime.location.column>0);
    assert.equal(runtime.checks,undefined);
    assert.equal((await api('challenge-check',{code:'function cancelWaiting(){while(true){}}'})).challenge.result,'timeout');
    await api('challenge-save',{code:candidate});
    await initialize();
    assert.equal((await api('open')).challenge.draft.code,candidate);
    const checkRequest={requestId:crypto.randomUUID(),code:candidate};
    const qualified=await api('challenge-check',checkRequest);
    assert.ok(qualified.challenge.passedAt);
    assert.equal(qualified.challenge.retest.available,false);
    assert.equal(qualified.challenge.retest.brief,undefined);
    await api('challenge-retest-start',{},400);
    assert.equal(qualified.commit,delivered.commit);
    assert.equal(await git(cwd,'status','--porcelain'),'A  notes.txt\n');
    const pilot=await fetch(endpoint.replace('club-project','club-pilot')).then(res=>res.json());
    assert.deepEqual(pilot.learners[0].challenge,{state:'passed',checks:7,lastResult:'passed'});
    assert.equal((await api('challenge-check',checkRequest)).challenge.passedAt,qualified.challenge.passedAt);
    await api('challenge-check',{...checkRequest,code:'changed'},400);
    const statePath=path.join(directory,'state.json');
    const state=JSON.parse(await fs.readFile(statePath,'utf8'));
    state.clubProject.challenge.passedAt=new Date(Date.now()-8*86400000).toISOString();
    await fs.writeFile(statePath,JSON.stringify(state));
    await initialize();
    const retest=(await api('challenge-retest-start')).challenge.retest;
    assert.equal(retest.available,true);
    assert.ok(retest.brief.includes('promoteEligible'));
    assert.equal(retest.checks,0);
    assert.equal((await api('challenge-retest-check',{code:retest.code})).challenge.retest.result,'variant-failed');
    const correctRetest=`function promoteEligible(activity, eligibleNames) {
      const confirmed=[...activity.confirmed], waiting=[];
      for (const name of activity.waiting) {
        if (confirmed.length<activity.capacity && eligibleNames.includes(name)) confirmed.push(name);
        else waiting.push(name);
      }
      return {...activity,confirmed,waiting};
    }`;
    for (const code of [correctRetest.replace('confirmed.length<activity.capacity','confirmed.length===activity.confirmed.length'),
      correctRetest.replace('for (const name of activity.waiting)', 'for (const name of [...activity.waiting].sort((a,b)=>eligibleNames.indexOf(a)-eligibleNames.indexOf(b)))')]) {
      assert.equal((await api('challenge-retest-check',{code})).challenge.retest.result,'variant-failed');
    }
    await api('challenge-retest-save',{code:correctRetest});
    await initialize();
    assert.equal((await api('open')).challenge.retest.code,correctRetest);
    const retestRequest={code:correctRetest,requestId:crypto.randomUUID()};
    const passed=(await api('challenge-retest-check',retestRequest)).challenge;
    assert.ok(passed.retest.passedAt);
    assert.equal(passed.retest.checks,4);
    assert.equal(passed.passedAt,state.clubProject.challenge.passedAt);
    assert.equal((await api('challenge-retest-check',retestRequest)).challenge.retest.checks,4);
    assert.equal(await git(cwd,'status','--porcelain'),'A  notes.txt\n');
    const exported=await fetch(endpoint.replace('club-project','export')).then(res=>res.json());
    assert.equal(exported.clubPilot.observations.length,0);
    assert.equal(exported.clubPilotSessions[0].report.observations[0].note,'首次运行');
    assert.equal(exported.clubPilotSessions[0].report.hints,2);
    assert.equal(exported.clubChallengeAttempts.length,9);
    assert.deepEqual(exported.clubRetestAttempts.map(entry=>entry.status),['variant-failed','variant-failed','variant-failed','passed']);
    assert.deepEqual(exported.clubPilotSessions[0].report.retest,{state:'passed',checks:4});
    const kinds=exported.clubPilotSessions[0].report.timeline.map(entry=>entry.kind);
    assert.ok(kinds.indexOf('first-run')>kinds.indexOf('hint'));
    assert.ok(kinds.includes('observation') && kinds.includes('retest-passed'));
    assert.deepEqual(exported.clubChallengeAttempts[1].baselineActual.waiting,['乙','丙','丁']);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(outer, { recursive: true, force: true });
  }
});

test('challenge runner interruption is recorded separately and remains retryable', async () => {
  const form={confirmed:'甲',waiting:'乙',cancelName:'乙',expectedConfirmed:'甲',expectedWaiting:''};
  const progress={step:3,challenge:{draft:{form,code:'candidate'},counterexample:{},attempts:[],source:'delivered'}};
  const context={
    run:async()=>({passed:false,checks:[],error:'执行器未返回结果'}),
    regressions:async()=>assert.fail('a candidate with no results cannot run the original regressions')
  };
  await handleClubChallenge(progress,{action:'challenge-check'},context);
  assert.equal(progress.challenge.attempts[0].status,'execution-unavailable');
  assert.equal(progress.challenge.passedAt,undefined);
  assert.equal(progress.challenge.attempts[0].regressionsPassed,null);
});

test('pilot metrics and observations respect the selected session and its time window', () => {
  const startedAt='2026-11-27T05:00:00Z';
  const inSession='2026-11-27T05:01:00Z';
  const state={
    clubProject:{startedAt:'2026-11-27T04:00:00Z',signupPassedAt:inSession,secondStartedAt:inSession,
      challenge:{startedAt,passedAt:'2026-11-27T06:00:00Z',attempts:[
        {action:'challenge-check',at:inSession,status:'timeout'},
        {action:'challenge-check',at:'2026-11-27T06:00:00Z',status:'passed'}
      ]}},
    clubPilot:[{id:'legacy'},{id:'in',sessionId:'first'},{id:'later',sessionId:'second'}]
  };
  const report=clubPilotSummary(state,{id:'first',startedAt,endedAt:'2026-11-27T05:10:00Z'});
  assert.equal(report.firstFixSeconds,null);
  assert.equal(report.secondEnteredAt,inSession);
  assert.deepEqual(report.challenge,{state:'started',checks:1,lastResult:'timeout'});
  assert.deepEqual(report.observations.map(entry=>entry.id),['in']);
});
