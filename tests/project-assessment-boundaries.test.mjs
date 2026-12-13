import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const storeCode = `const fs=require('node:fs');
function createStore(file){return {load(){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return [];throw e;}},save(rows){fs.writeFileSync(file,JSON.stringify(rows));}};}
module.exports={createStore};`;
const appCode = `const http=require('node:http');
exports.createApp=store=>http.createServer((req,res)=>{res.setHeader('content-type','application/json');let result;
if(req.method!=='GET'){res.statusCode=405;result={error:'method'};}
else if(req.url==='/orders'){result=store.load().filter(row=>row.status==='paid');}
else if(req.url==='/summary'){result={total:store.load().filter(row=>row.status==='paid').reduce((sum,row)=>sum+row.amount,0)};}
else{res.statusCode=404;result={error:'missing'};}res.end(JSON.stringify(result));});`;

test('evidence export omits live project files until the project exam ends', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devlabs-project-export-'));
  process.env.DEVLABS_DATA_DIR = dir;
  const { initialize, createServer } = await import('../server.mjs');
  await initialize();
  const server = createServer();
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const base = 'http://127.0.0.1:' + server.address().port;
  const getExport = async () => {
    const response = await fetch(base + '/api/export');
    assert.equal(response.status, 200);
    return response.json();
  };
  const post = async (url, body) => {
    const response = await fetch(base + url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    return result;
  };
  const route = (action, extra) => post('/api/route', { action, ...extra });

  await route('select', { unitId: 'store' });
  await route('diagnostic-skip');
  await post('/api/file', { file: 'store.cjs', content: storeCode });
  let result = await route('practice');
  result = await route('answer', { questionId: result.route.question.id });
  assert.equal(result.route.lab.lastResult.passed, true);
  assert.equal((await getExport()).project['store.cjs'], storeCode);

  result = await route('unit-exam');
  const examId = result.route.exam.id;
  const marker = 'current-exam-work';
  const currentCode = storeCode + '\n// ' + marker;
  await post('/api/file', { file: 'store.cjs', content: currentCode });
  for (const action of ['exam-pause', 'exam-resume']) {
    const evidence = await getExport();
    assert.equal(evidence.project, undefined);
    assert.equal(evidence.projectExport.included, false);
    assert.equal(JSON.stringify(evidence).includes(marker), false);
    assert.ok(evidence.routeEvidence.attempts.some(attempt => attempt.projectSnapshot?.['store.cjs'] === storeCode));
    result = await route(action);
    assert.equal(result.route.exam.id, examId);
  }
  assert.equal(result.project['store.cjs'], currentCode);
  result = await route('answer', { questionId: result.route.question.id });
  assert.equal(result.route.exam.passed, true);
  const completed = await getExport();
  assert.equal(completed.projectExport.included, true);
  assert.equal(completed.project['store.cjs'], currentCode);
  assert.ok(completed.routeEvidence.attempts.some(attempt => attempt.examId === examId && attempt.projectSnapshot));
});

test('store and HTTP checks load only their assessed module; full delivery catches either broken module', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devlabs-review-modules-'));
  try {
    await fs.mkdir(path.join(dir, 'data'));
    await fs.copyFile('templates/order-service/checks.cjs', path.join(dir, 'checks.cjs'));
    const run = mode => spawnSync(process.execPath, [path.join(dir, 'checks.cjs'), mode], { encoding: 'utf8', timeout: 9000 });
    await fs.writeFile(path.join(dir, 'store.cjs'), storeCode);
    await fs.writeFile(path.join(dir, 'app.cjs'), 'invalid JavaScript code');
    let result = run('store');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(JSON.parse(result.stdout).results.every(check => check.passed));
    assert.notEqual(run('all').status, 0);
    await fs.writeFile(path.join(dir, 'app.cjs'), appCode);
    await fs.writeFile(path.join(dir, 'store.cjs'), 'invalid JavaScript code');
    result = run('api');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(JSON.parse(result.stdout).results.every(check => check.passed));
    assert.notEqual(run('all').status, 0);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
