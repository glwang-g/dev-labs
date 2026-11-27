import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { challengeView, handleClubChallenge } from './club-challenge.mjs';
import { pilotMilestone } from './club-pilot.mjs';
import cases from '../templates/club-signup/cases.cjs';

const { event, sample, signupCases, cancelCase, cancelCases } = cases;
const files = ['signup.cjs', 'check.cjs', 'cases.cjs', 'README.md'];
const legacySupport = {
  'cases.cjs': '76075d47f54499a45fdbbe0cecb730754a8187baa4628f1fb8a77d52e33a988a',
  'check.cjs': '8d86378841b58a78c0d1513ceb29cbc701265b717a5edd8ab77737a681073f7b',
  'README.md': '6438a26a669a811f571c17ac45d4020d849ab95b79ba69bea00dee626ce643f7'
};
const fileDigest = value => createHash('sha256').update(value).digest('hex');

function observe(progress, action, outcome, detail = '') {
  const at = new Date().toISOString();
  progress.observations ||= [];
  if (action === 'hint') {
    progress.pilotHints ||= progress.observations.filter(entry => entry.action === 'hint').map(entry => entry.at);
    progress.pilotHints.push(at);
  }
  const entry={step:progress.step,action,outcome,detail,at};
  const milestone=pilotMilestone(entry);
  if (milestone) {
    progress.pilotMilestones ||= Object.fromEntries(progress.observations.map(pilotMilestone).filter(Boolean).reverse()
      .map(item=>[JSON.stringify([item.kind,item.step,item.level]),item]));
    progress.pilotMilestones[JSON.stringify([milestone.kind,milestone.step,milestone.level])] ??= milestone;
  }
  progress.observations.push(entry);
  if (progress.observations.length > 80) progress.observations.shift();
}

export const clubTasks = ['修好最后一个名额', '取消报名后递补', '交付可复查的改动'];

function normalizeForm(step, values) {
  const limits = step === 2
    ? { summary: 250, reproduction: 600 }
    : { confirmed: 450, waiting: 450, cancelName: 450, expectedConfirmed: 450, expectedWaiting: 450 };
  return Object.fromEntries(
    Object.entries(limits).map(([field, limit]) => [field, String(values?.[field] ?? '').slice(0, limit)])
  );
}

function studentCase(body) {
  const parseNames = value => String(value ?? '').split(/[，,]/).map(s => s.trim()).filter(Boolean);
  const confirmed = parseNames(body.confirmed), waiting = parseNames(body.waiting);
  const name = String(body.cancelName ?? '').trim();
  const expectedConfirmed = parseNames(body.expectedConfirmed);
  const expectedWaiting = parseNames(body.expectedWaiting);
  const names = [...confirmed, ...waiting];
  if (!confirmed.length || names.length > 12 || names.some(s => s.length > 30) || new Set(names).size !== names.length || !confirmed.includes(name)) {
    throw new Error('请填写互不重复的正式与候补名单，并从正式名单中选一人取消。最多 12 人。');
  }
  const entry = cancelCase(event(confirmed.length, confirmed, waiting), name);
  return { ...entry, name: '你的回归反例', expected: event(confirmed.length, expectedConfirmed, expectedWaiting), contract: entry.expected };
}

export function createClubProject({ directory, template, command, evaluate }) {
  const signupPath = path.join(directory, 'signup.cjs');
  const regressionPath = path.join(directory, 'regression.json');
  const gitDir = path.join(directory, '.git');
  const gitAt = (workTree, ...args) => command('git', [
    '--git-dir=' + gitDir, '--work-tree=' + workTree, '-c', 'core.hooksPath=/dev/null', ...args
  ], { cwd: workTree });
  const git = (...args) => gitAt(directory, ...args);
  async function mustGit(...args) {
    const result = await git(...args);
    if (result.code !== 0) throw new Error(result.output.trim() || 'Git 操作失败');
    return result.output.trim();
  }

  async function open() {
    await fs.mkdir(directory, { recursive: true });
    if (await fs.realpath(directory) !== directory) throw new Error('社团项目需要自己的本机练习目录。');
    const metadata = await fs.lstat(gitDir).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!metadata) await mustGit('init', '-b', 'main');
    else if (!metadata.isDirectory()) throw new Error('社团项目需要独立的 .git 目录。');
    const commonDir = await mustGit('rev-parse', '--path-format=absolute', '--git-common-dir');
    if (await fs.realpath(commonDir) !== gitDir) throw new Error('社团项目不能共用其他仓库的 Git 历史。');

    let changedCases = false;
    for (const file of files) {
      try {
        await fs.copyFile(path.join(template, file), path.join(directory, file), fs.constants.COPYFILE_EXCL);
        if (file === 'cases.cjs') changedCases = true;
      }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (!legacySupport[file]) continue;
        const target = path.join(directory, file);
        if (!(await fs.lstat(target)).isFile()) continue;
        const digest = fileDigest(await fs.readFile(target));
        if (digest === legacySupport[file]) {
          await fs.copyFile(path.join(template, file), target);
          if (file === 'cases.cjs') changedCases = true;
        }
      }
    }
    const head = await git('rev-parse', '--verify', 'HEAD');
    if (head.code !== 0) {
      await mustGit('config', 'user.name', 'DevLabs Learner');
      await mustGit('config', 'user.email', 'learner@devlabs.local');
      // Build the baseline from the template even when the workspace already has learner edits.
      const staged = await gitAt(template, 'add', '--', ...files);
      if (staged.code !== 0) throw new Error(staged.output.trim() || '无法创建社团项目的初始快照。');
      await mustGit('commit', '-m', 'chore: start club signup exercise');
    }
    return changedCases;
  }

  const run = (code, fn, cases, maxCodeLength) => evaluate({ kind: 'function', fn, cases, maxCodeLength }, { code });

  async function confirmCheckedCode(code) {
    if (await fs.readFile(signupPath, 'utf8') !== code) throw new Error('报名规则在检查期间已变化，请确认新代码后重试。');
  }

  async function regressions(code, regression, checkWorkingCopy = true) {
    const limit = checkWorkingCopy ? undefined : 32001;
    const signup = await run(code, 'signUp', signupCases, limit);
    if (!regression) {
      if (checkWorkingCopy) await confirmCheckedCode(code);
      return signup;
    }
    const cancel = await run(code, 'cancel', [...cancelCases, regression], limit);
    if (checkWorkingCopy) await confirmCheckedCode(code);
    return { passed: signup.passed && cancel.passed, checks: [...signup.checks, ...cancel.checks],
      error: signup.error || cancel.error, diagnostic: signup.error ? signup.diagnostic : cancel.diagnostic,
      status: [signup.status, cancel.status].includes('unassessed') ? 'unassessed' : undefined };
  }

  async function inspectRegression(regression) {
    let contents;
    try { contents = await fs.readFile(regressionPath); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { issue: 'missing' };
    }
    try {
      const actual = JSON.parse(contents.toString('utf8'));
      return { issue: isDeepStrictEqual(actual, regression) ? null : 'changed', contents };
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return { issue: 'invalid', contents };
    }
  }

  function writeRegression(regression) {
    return fs.writeFile(regressionPath, JSON.stringify(regression, null, 2) + '\n');
  }

  async function deliveryChecks(code, regression) {
    const result = await regressions(code, regression);
    if (!result.passed) return result;
    for (const file of ['check.cjs', 'cases.cjs']) {
      const [actual, expected] = await Promise.all([directory, template].map(root => fs.readFile(path.join(root, file))));
      if (!actual.equals(expected)) throw new Error('请恢复项目提供的 ' + file + ' 后再交付。');
    }
    if (!regression || (await inspectRegression(regression)).issue) {
      throw new Error('仓库中的回归用例缺失或已改变。请刷新交付页，恢复第二关保存的 regression.json。');
    }
    const local = await command(process.execPath, [
      '--permission', '--allow-fs-read=' + directory, '--max-old-space-size=64', 'check.cjs'
    ], { cwd: directory });
    await confirmCheckedCode(code);
    const passed = local.code === 0;
    result.checks.push({
      name: '仓库中的 node check.cjs',
      passed,
      ...(passed ? {} : { error: local.output.trim().slice(0, 2000) || '仓库中的回归脚本执行失败。' })
    });
    return { ...result, passed };
  }

  return async function handle(state, body) {
    const changedCases = (!state.clubProject || state.clubProject.step < 3) && await open();
    const progress = state.clubProject ||= { step: 0, startedAt: new Date().toISOString() };
    let code = await fs.readFile(signupPath, 'utf8');
    if (progress.step < 3) {
      const digest = fileDigest(code);
      if (progress.codeDigest && progress.codeDigest !== digest) {
        progress.result = null;
        progress.trial = null;
        delete progress.diff;
        if (progress.step === 0) progress.preview = sample;
      }
      progress.codeDigest = digest;
    }
    if (changedCases && progress.result) {
      progress.result = null;
      if (progress.step === 0) progress.preview = sample;
    }
    const isTransition = body.action === 'next' || body.action === 'deliver';
    const requestId = isTransition ? body.requestId : undefined;
    if (requestId !== undefined && (typeof requestId !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId))) {
      throw new Error('项目请求编号无效。');
    }
    const fingerprint = requestId && fileDigest(JSON.stringify({
      action: body.action,
      step: body.step,
      code: body.code,
      form: body.step > 0 ? normalizeForm(body.step, body.form || body) : null
    }));
    const replay = requestId && Object.values(progress.transitionReceipts ?? {}).find(entry => entry.id === requestId);
    if (replay && replay.fingerprint !== fingerprint) throw new Error('重复请求的内容不一致。');
    if (['challenge-start', 'challenge-save', 'challenge-counterexample', 'challenge-check',
      'challenge-retest-start', 'challenge-retest-save', 'challenge-retest-check'].includes(body.action)) {
      await handleClubChallenge(progress, body, {
        deliveredSource: () => mustGit('show', progress.commit + ':signup.cjs'),
        run,
        regressions: source => regressions(source, progress.regression, false)
      });
    } else if (body.action === 'open') {
      if (progress.preview === undefined) progress.preview = sample;
    } else if (!replay) {
      if (body.step !== progress.step) throw new Error('任务进度已改变，请重新打开项目。');
      const allowed = [
        ['signup', 'next', 'save', 'hint'],
        ['trial', 'validate', 'next', 'save', 'hint'],
        ['validate', 'diff', 'deliver', 'save', 'restore-regression'],
        []
      ];
      if (!allowed[progress.step].includes(body.action)) throw new Error('当前任务无法执行此操作。');
      const editable = progress.step < 2;
      const formKey = progress.step === 2 ? 'deliveryDraft' : 'form';
      const draft = progress.step > 0 && (body.form || body.action === 'deliver')
        ? normalizeForm(progress.step, body.form || body)
        : null;
      if (draft && Object.hasOwn(body, 'baseForm')) {
        const savedForm = normalizeForm(progress.step, progress[formKey]);
        if (!isDeepStrictEqual(draft, savedForm) &&
            !isDeepStrictEqual(normalizeForm(progress.step, body.baseForm), savedForm)) {
          const subject = progress.step === 2 ? '交付说明' : '反例表单';
          throw new Error(subject + '已在别处修改。请刷新后比较本机版本和浏览器草稿。');
        }
      }
      if (editable && typeof body.code === 'string') {
        if (body.code.length > 16000) throw new Error('代码不能超过 16000 字符。');
        if (code !== body.code) {
          if (Object.hasOwn(body, 'baseCode') && body.baseCode !== code) {
            throw new Error('报名规则已在别处修改。请刷新后比较本机版本和浏览器草稿。');
          }
          await fs.writeFile(signupPath, body.code);
          code = body.code;
          progress.codeDigest = fileDigest(code);
          progress.result = null;
          progress.trial = null;
          if (progress.step === 0) progress.preview = sample;
        }
      }
      if (draft) {
        if (progress.step === 1 && !isDeepStrictEqual(draft, progress.form)) progress.trial = null;
        progress[formKey] = draft;
      }
      switch (body.action) {
        case 'save':
          break;
        case 'hint': {
          progress.hints ||= {};
          progress.hints[progress.step] = Math.min(2, (progress.hints[progress.step] || 0) + 1);
          observe(progress, 'hint', 'shown', '第 ' + progress.hints[progress.step] + ' 条提示');
          break;
        }
        case 'signup': {
          if (progress.step !== 0) throw new Error('当前任务不是报名边界。');
          progress.result = await regressions(code);
          progress.signupPreviewed = true;
          progress.preview = progress.result.checks[0]?.actual ?? null;
          observe(progress, 'signup', progress.result.passed ? 'passed' : 'failed',
            progress.result.error ? '代码无法执行' : progress.result.checks.find(check => !check.passed)?.name);
          if (progress.result.passed) progress.signupPassedAt ||= new Date().toISOString();
          break;
        }
        case 'trial': {
          if (progress.step !== 1) throw new Error('当前任务不接收取消反例。');
          let parsed;
          try { parsed = studentCase(progress.form || {}); }
          catch (error) {
            progress.trial = { inputError: error.message };
            observe(progress, 'trial', 'invalid-input');
            break;
          }
          const { contract, ...test } = parsed;
          const starter = await fs.readFile(path.join(template, 'signup.cjs'), 'utf8');
          const baseline = await run(starter, 'cancel', [test]);
          const current = await run(code, 'cancel', [test]);
          await confirmCheckedCode(code);
          const expectedValid = isDeepStrictEqual(test.expected, contract);
          const retained = expectedValid && baseline.checks.length === 1 && !baseline.checks[0].passed;
          progress.trial = { expectedValid, retained, expected: test.expected, baseline: baseline.checks[0]?.actual, current: current.checks[0]?.actual, passed: current.passed, error: current.error };
          observe(progress, 'trial', !expectedValid ? 'wrong-expectation' : !retained ? 'no-defect' : current.passed ? 'passed' : 'reproduced');
          if (retained) {
            await writeRegression(test);
            if (!isDeepStrictEqual(progress.regression, test)) progress.result = null;
            progress.regression = test;
          }
          break;
        }
        case 'validate':
        case 'next': {
          if (body.action === 'next' && !editable) throw new Error('已进入交付。');
          if (progress.step > 0 && !progress.regression) throw new Error('请先试运行并保存一个有效的递补反例。');
          const result = progress.step === 2 ? await deliveryChecks(code, progress.regression) : await regressions(code, progress.regression);
          progress.result = result;
          observe(progress, body.action, result.passed ? 'passed' : 'failed',
            result.error ? '代码无法执行' : result.checks.find(check => !check.passed)?.name);
          if (body.action === 'next' && result.passed) {
            if (progress.step === 0) {
              progress.signupPassedAt ||= new Date().toISOString();
              progress.secondStartedAt ||= new Date().toISOString();
            }
            progress.step += 1;
            progress.result = null;
            progress.advancedAt = new Date().toISOString();
          }
          break;
        }
        case 'diff': {
          if (progress.step < 2) throw new Error('完成两项修复后可以查看交付差异。');
          const base = (await mustGit('rev-list', '--max-parents=0', 'HEAD')).split('\n')[0];
          const sourceDiff = await mustGit('diff', '--no-ext-diff', base, '--', ...files);
          const regression = await git('diff', '--no-ext-diff', '--no-index', '--', '/dev/null', 'regression.json');
          progress.diff = [sourceDiff, regression.code === 1 ? regression.output.trim() : ''].filter(Boolean).join('\n\n');
          break;
        }
        case 'restore-regression': {
          if (!progress.regression) throw new Error('没有可恢复的已确认反例。');
          const { issue, contents } = await inspectRegression(progress.regression);
          if (!issue) break;
          if (contents) {
            const backups = path.join(path.dirname(directory), 'club-regression-backups');
            await fs.mkdir(backups, { recursive: true });
            const backup = path.join(backups, randomUUID() + '.json');
            await fs.writeFile(backup, contents, { flag: 'wx' });
            progress.regressionBackup = backup;
          }
          await writeRegression(progress.regression);
          progress.result = null;
          delete progress.diff;
          break;
        }
        case 'deliver': {
          if (progress.step !== 2) throw new Error('当前任务不接收交付。');
          const summary = draft.summary.trim();
          const reproduction = draft.reproduction.trim();
          if (!summary || !reproduction) throw new Error('请填写改动说明和复现步骤。');
          progress.result = await deliveryChecks(code, progress.regression);
          observe(progress, 'deliver', progress.result.passed ? 'passed' : 'failed',
            progress.result.checks.find(check => !check.passed)?.name);
          if (!progress.result.passed) break;
          await fs.writeFile(path.join(directory, 'DELIVERY.md'), '# 交付说明\n\n' + summary + '\n\n## 如何复查\n\n' + reproduction + '\n\n运行 node check.cjs 可执行全部报名、取消和自建回归用例。\n');
          const deliveryFiles = [...files, 'regression.json', 'DELIVERY.md'];
          await mustGit('add', '--', ...deliveryFiles);
          const staged = await git('diff', '--cached', '--quiet', '--', ...deliveryFiles);
          if (staged.code === 1) await mustGit('commit', '-m', 'fix: verify club signup and waitlist', '--only', '--', ...deliveryFiles);
          else if (staged.code !== 0) throw new Error(staged.output || '无法检查暂存改动。');
          progress.commit = await mustGit('rev-parse', '--short', 'HEAD');
          progress.step = 3;
          progress.deliveredAt = new Date().toISOString();
          break;
        }
        default: throw new Error('未知的项目操作。');
      }
      if (requestId && progress.step !== body.step) {
        progress.transitionReceipts ||= {};
        progress.transitionReceipts[body.step] = { id: requestId, fingerprint };
      }
    }
    const regressionIssue = progress.step === 2 && progress.regression
      ? (await inspectRegression(progress.regression)).issue
      : null;
    if (regressionIssue && progress.result?.passed) progress.result = null;
    const { transitionReceipts, challenge, ...view } = progress;
    return { ...view, challenge: challengeView(challenge), code, directory, regressionIssue, tasks: clubTasks };
  };
}
