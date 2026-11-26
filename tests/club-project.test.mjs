import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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
    const initial = await api('open');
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
    const second = await api('next', { step: 0 });
    assert.equal(second.step, 1);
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
    const replacement = await api('trial', { step: 1, form: newForm });
    assert.equal(replacement.trial.retained, true);
    assert.equal(replacement.result, null);
    assert.deepEqual(replacement.regression.expected.waiting, ['丙']);
    assert.equal((await api('next', { step: 1 })).step, 2);
    assert.match((await api('diff', { step: 2 })).diff, /regression\.json/);
    const delivery = { summary: '修复报名边界和候补递补', reproduction: '用满员活动取消乙并核对丙转正。' };
    await api('save', { step: 2, form: delivery });
    assert.deepEqual((await api('open')).deliveryDraft, delivery);
    await fs.writeFile(path.join(cwd, 'signup.cjs'), fixed.replace('module.exports = { signUp, cancel }', 'module.exports = {}'));
    const missingExports = await api('deliver', { step: 2, ...delivery });
    assert.equal(missingExports.step, 2);
    assert.equal(missingExports.result.checks.at(-1).name, '仓库中的 node check.cjs');
    assert.equal(missingExports.result.checks.at(-1).passed, false);
    await fs.writeFile(path.join(cwd, 'signup.cjs'), fixed);
    await fs.writeFile(path.join(cwd, 'notes.txt'), 'keep this separate');
    await git(cwd, 'add', 'notes.txt');
    const delivered = await api('deliver', { step: 2, ...delivery });
    assert.equal(delivered.step, 3);
    assert.match(delivered.commit, /^[a-f0-9]+$/);
    assert.equal(await git(cwd, 'status', '--porcelain'), 'A  notes.txt\n');
    assert.match(await git(cwd, 'show', '--name-only', '--format=', 'HEAD'), /DELIVERY\.md/);
    assert.equal(await git(outer, 'rev-parse', 'HEAD'), outerHead);
    assert.equal(await git(outer, 'diff', '--cached'), outerStaged);
    assert.equal((await command(process.execPath, ['check.cjs'], { cwd })).code, 0);
    assert.equal(await fs.readFile(orderPath, 'utf8'), orderSource);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(outer, { recursive: true, force: true });
  }
});
