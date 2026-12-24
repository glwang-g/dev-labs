import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';

const exec = promisify(execFile);

// This runner is only for trusted local authors and learners.
export async function verifyRustFiles(source, cases) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'knowvia-rust-files-'));
  const binary = path.join(root, 'exercise');
  const limits = {maxBuffer: 64 * 1024, killSignal: 'SIGKILL'};
  try {
    await fs.writeFile(path.join(root, 'main.rs'), source);
    try {
      await exec('rustc', ['--edition=2021', 'main.rs', '-o', binary],
        {...limits, cwd: root, timeout: 10000});
    } catch (error) {
      const unavailable = error.code === 'ENOENT';
      return cases.map(({name}) => ({name, passed: false,
        reason: unavailable ? '工具链不可用' : '编译失败或超时', diagnostic: error.stderr?.slice(0, 2000)}));
    }
    const results = [];
    for (const [index, item] of cases.entries()) {
      const cwd = path.join(root, 'case-' + index);
      await fs.mkdir(cwd);
      await fs.writeFile(path.join(cwd, 'input.txt'), item.input);
      try {
        await exec(binary, [], {...limits, cwd, timeout: 2000});
      } catch {
        results.push({name: item.name, passed: false, reason: '运行失败或超时'});
        continue;
      }
      const target = path.join(cwd, 'output.txt');
      const stat = await fs.lstat(target).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (!stat?.isFile() || stat.size > 64 * 1024) {
        results.push({name: item.name, passed: false,
          reason: stat ? '目标文件格式或大小不符合要求' : '目标文件未生成'});
        continue;
      }
      const actual = await fs.readFile(target, 'utf8');
      const normalize = value => value.replace(/\r\n/g, '\n');
      const passed = normalize(actual) === normalize(item.expected);
      results.push({name: item.name, passed, reason: passed ? '文件内容匹配' : '文件内容不匹配', actual: actual.slice(0, 2000)});
    }
    return results;
  } finally {
    await fs.rm(root, {recursive: true, force: true});
  }
}
