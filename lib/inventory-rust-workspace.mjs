import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runLocalCommand} from './local-command.mjs';
import {inventoryRustLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const inventoryRustStarter=fileURLToPath(new URL('../templates/inventory-rust/',import.meta.url));
export const inventoryRustFiles=['Cargo.toml','Cargo.lock','main.rs','start.mjs'];
const workspace=createPracticeWorktree({
 starter:inventoryRustStarter,files:[...inventoryRustFiles,'inventory.rs','.gitignore','README.md'],
 baselineFiles:['reference.cjs','reference.json'],initialMessage:'Initial Rust inventory migration exercise',
 labs:inventoryRustLabs,branchPrefix:'devlabs-rust-',editable:'inventory.rs',evidenceName:'devlabs-rust-evidence'
});

async function prepare(directory,referenceDirectory,commit){
 if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit??''))throw new Error('需要 JavaScript 库存交付的完整提交号。');
 const cwd=await fs.realpath(referenceDirectory);
 const options={cwd,env:{GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1'}};
 const root=await runLocalCommand('git',['rev-parse','--show-toplevel'],options);
 if(root.code!==0||root.output.trim()!==cwd)throw new Error('请选择 JavaScript 库存练习仓库的根目录。');
 const type=await runLocalCommand('git',['cat-file','-t',commit],options);
 if(type.code!==0||type.output.trim()!=='commit')throw new Error('JavaScript 基线必须是可读取的 Git 提交。');
 const source=await runLocalCommand('git',['cat-file','blob',commit+':store.cjs'],options);
 if(source.code!==0||!source.output||Buffer.byteLength(source.output)>16000){
  throw new Error('无法读取该 JavaScript 提交的库存实现。');
 }
 await workspace.prepare(directory,{'reference.cjs':source.output,'reference.json':JSON.stringify({commit})+'\n'});
}

export const inventoryRustWorkspace={...workspace,prepare};
