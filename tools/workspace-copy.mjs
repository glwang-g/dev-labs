import path from 'node:path';
import {copyWorkspace} from '../lib/workspace-copy.mjs';

const [action, source, destination] = process.argv.slice(2);
try {
  if (!['backup','restore'].includes(action) || !source || !destination) {
    throw new Error('用法：node tools/workspace-copy.mjs backup|restore 源目录 新目标目录');
  }
  await copyWorkspace(path.resolve(source),path.resolve(destination));
  console.log(action==='backup'?'备份已写入新目录。':'恢复完成。可用新目录启动 DevLabs。');
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
