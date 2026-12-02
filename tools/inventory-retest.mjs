import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventoryRetestVersion as version,inventoryRetestLabels as labels} from '../lib/inventory-transfer.mjs';

const template = fileURLToPath(new URL('../templates/inventory-transfer/', import.meta.url));
const baseline = 'refs/tags/devlabs-' + version;
const starter = path.join(template, 'store-retry-broken.cjs');
const files = [
  ['store-retry-broken.cjs', 'store.cjs'],
  ['README-retry.md', 'README.md'],
  ['service.cjs', 'service.cjs'],
  ['check.cjs', 'check.cjs'],
  ['run-regression.cjs', 'run-regression.cjs']
];

function git(directory, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: directory, timeout: 8000, maxBuffer: 256_000,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function committedFile(directory, commit, file) {
  const entry = git(directory, 'ls-tree', commit, '--', file).toString();
  if (!/^100(?:644|755) blob /.test(entry)) throw new Error('提交需要包含普通文件 ' + file + '。');
  return git(directory, 'show', commit + ':' + file);
}

async function prepare(directory) {
  await fs.mkdir(directory);
  for (const [source, target] of files) {
    await fs.copyFile(path.join(template, source), path.join(directory, target));
  }
  git(directory, 'init', '-q', '-b', 'main');
  git(directory, 'add', '--', ...files.map(([, target]) => target));
  git(directory, '-c', 'user.name=DevLabs', '-c', 'user.email=devlabs@devlabs.local',
    '-c', 'commit.gpgsign=false', 'commit', '-qm', 'chore: start inventory retry assessment');
  git(directory, 'update-ref', baseline, 'HEAD');
  return {version, directory, baseline: git(directory, 'rev-parse', 'HEAD').toString().trim()};
}

function run(directory, script, args, expected, label, {http = false} = {}) {
  const result = spawnSync(process.execPath, [
    '--permission', '--allow-fs-read=' + directory, '--allow-fs-read=' + template,
    ...(http ? ['--allow-net'] : []), '--max-old-space-size=96', path.join(template, script), ...args
  ], {cwd: directory, encoding: 'utf8', timeout: 8000, maxBuffer: 60_000});
  const passed = !result.error && result.status === expected;
  return {
    label, passed,
    ...(passed ? {} : {detail: (result.error?.message || result.stderr || result.stdout || '执行未完成')
      .split('\n').slice(0, 6).join('\n').trim()})
  };
}

async function review(directory, ref) {
  if (!/^[a-f0-9]{7,64}$/i.test(ref ?? '')) throw new Error('请提供 Git 提交标识。');
  const root = git(directory, 'rev-parse', '--show-toplevel').toString().trim();
  if (root !== await fs.realpath(directory)) throw new Error('请指定复测仓库的根目录。');
  const commit = git(directory, 'rev-parse', '--verify', ref + '^{commit}').toString().trim();
  const baseCommit = git(directory, 'rev-parse', '--verify', baseline + '^{commit}').toString().trim();
  const original = committedFile(directory, baseCommit, 'store.cjs');
  if (baseCommit === commit || !original.equals(await fs.readFile(starter))) {
    throw new Error('请检查基线版本，并提供后续的学员提交。');
  }
  git(directory, 'merge-base', '--is-ancestor', baseCommit, commit);
  const changed = committedFile(directory, commit, 'store.cjs');
  const regression = committedFile(directory, commit, 'regression.cjs');
  const temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devlabs-inventory-retest-')));
  try {
    const originalFile = path.join(temporary, 'original.cjs');
    const changedFile = path.join(temporary, 'store.cjs');
    const regressionFile = path.join(temporary, 'regression.cjs');
    await fs.writeFile(originalFile, original);
    await fs.writeFile(changedFile, changed);
    await fs.writeFile(regressionFile, regression);
    const checks = [
      run(temporary, 'run-regression.cjs', [originalFile, regressionFile], 3, labels.baseline),
      run(temporary, 'run-regression.cjs', [changedFile, regressionFile], 0, labels.submission),
      run(temporary, 'retry-check.cjs', [changedFile], 0, labels.retry),
      run(temporary, 'check.cjs', [changedFile, '481'], 0, labels.regression, {http: true})
    ];
    return {version, commit, baseline: baseCommit, checks, passed: checks.every(check => check.passed)};
  } finally {
    await fs.rm(temporary, {recursive: true, force: true});
  }
}

try {
  const [action, target, ref] = process.argv.slice(2);
  if (!target || !((action === 'prepare' && !ref) || (action === 'review' && ref))) {
    throw new Error('用法：node tools/inventory-retest.mjs prepare 新目录 | review 仓库目录 提交标识');
  }
  const directory = path.resolve(target);
  const result = action === 'prepare' ? await prepare(directory) : await review(directory, ref);
  console.log(JSON.stringify(result, null, 2));
  if (result.passed === false) process.exitCode = 1;
} catch (error) {
  console.error(error.stderr?.toString().trim() || error.message);
  process.exitCode = 1;
}
