import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {copyWorkspace,importGuestWorkspace,workspaceContents} from '../lib/workspace-copy.mjs';

const execute=promisify(execFile);
test('workspace backup preserves drafts and Git history, and import never replaces an existing workspace', async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-copy-'));
  try {
    const source=path.join(directory,'source'), repo=path.join(source,'club-signup');
    await fs.mkdir(repo,{recursive:true});
    const git=(cwd,...args)=>execute('git',args,{cwd});
    await git(repo,'init','-q');
    await fs.writeFile(path.join(repo,'signup.cjs'),'// draft');
    await git(repo,'add','signup.cjs');
    await git(repo,'-c','user.name=Test','-c','user.email=test@example.test','commit','-qm','fixture');
    await fs.writeFile(path.join(source,'state.json'),'{"route":{"attempts":[{}]}}');
    const backup=path.join(directory,'backup'), restored=path.join(directory,'restored');
    await copyWorkspace(source,backup);
    await copyWorkspace(backup,restored);
    const result=await git(path.join(restored,'club-signup'),'show','HEAD:signup.cjs');
    assert.equal(result.stdout,'// draft');
    assert.equal((await workspaceContents(restored)).attempts,1);
    await assert.rejects(copyWorkspace(source,restored),/EEXIST/);
    await assert.rejects(copyWorkspace(source,path.join(source,'inside')),/源数据目录/);
    const assigned=path.join(directory,'student');
    await importGuestWorkspace(source,assigned,'guest-one');
    await fs.writeFile(path.join(assigned,'state.json'),'{"attempts":[{},{}]}');
    await importGuestWorkspace(source,assigned,'guest-one');
    assert.equal((await workspaceContents(assigned)).attempts,2);
    await assert.rejects(importGuestWorkspace(source,assigned,'guest-two'),/已有工作区/);
    await fs.symlink(repo,path.join(source,'link'));
    const rejected=path.join(directory,'rejected');
    await assert.rejects(copyWorkspace(source,rejected),/特殊文件/);
    await assert.rejects(fs.stat(rejected),{code:'ENOENT'});
  } finally { await fs.rm(directory,{recursive:true,force:true}); }
});
