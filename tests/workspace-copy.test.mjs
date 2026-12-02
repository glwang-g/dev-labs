import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createAccounts} from '../lib/accounts.mjs';
import {copyWorkspace,importGuestWorkspace,workspaceContents} from '../lib/workspace-copy.mjs';
import {manifestName} from '../lib/workspace-manifest.mjs';

const execute=promisify(execFile);
const cli=fileURLToPath(new URL('../tools/workspace-copy.mjs',import.meta.url));
const run=(...args)=>execute(process.execPath,[cli,...args]);
const json=async (...args)=>JSON.parse((await run(...args)).stdout);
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

test('backup command records deterministic relative file hashes and empty directories',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-copy-manifest-'));
  try {
    const source=path.join(directory,'source'),destination=path.join(directory,'backup');
    await fs.mkdir(path.join(source,'empty'),{recursive:true});
    const content='{"draft":"本地草稿"}\n';
    await fs.writeFile(path.join(source,'state.json'),content);
    await run('backup',source,destination);
    const manifest=JSON.parse(await fs.readFile(path.join(destination,manifestName),'utf8'));
    assert.equal(manifest.format,'devlabs-workspace-backup-1');
    assert.deepEqual(manifest.entries,[{path:'empty',kind:'directory'},
      {path:'state.json',kind:'file',bytes:Buffer.byteLength(content),
        sha256:createHash('sha256').update(content).digest('hex')}]);
    assert.equal((await fs.stat(path.join(destination,manifestName))).mode&0o777,0o600);
    assert.equal(await fs.readFile(path.join(destination,'state.json'),'utf8'),content);
    await assert.rejects(fs.access(path.join(source,manifestName)),{code:'ENOENT'});
    assert.deepEqual(await json('verify',destination),{passed:true,checked:2,issues:[]});
    await fs.rmdir(path.join(destination,'empty'));
    await fs.writeFile(path.join(destination,'state.json'),content.replace('本地','修改'));
    await fs.writeFile(path.join(destination,'extra'),'extra');
    await assert.rejects(run('verify',destination),error=>{
      assert.equal(error.code,1);
      assert.deepEqual(JSON.parse(error.stdout).issues,[{path:'empty',status:'missing'},
        {path:'state.json',status:'changed'},{path:'extra',status:'added'}]);
      return true;
    });
  } finally { await fs.rm(directory,{recursive:true,force:true}); }
});

test('restore previews and reports mixed backups, verifies practice commits, and rejects damaged sources',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-restore-report-'));
  try {
    const source=path.join(directory,'source'),backup=path.join(directory,'backup'),restored=path.join(directory,'restored');
    const learner=path.join(source,'learners','learner-fixture'),guest=path.join(source,'guests','guest-fixture');
    const repo=path.join(learner,'inventory-transfer');
    await fs.mkdir(repo,{recursive:true});
    await fs.mkdir(guest,{recursive:true});
    const accounts=createAccounts(path.join(source,'accounts.sqlite'));
    try { await accounts.add({email:'restore@example.test',name:'Private learner name',password:'only a local fixture'},'student'); }
    finally { accounts.close(); }
    const git=(...args)=>execute('git',['-c','user.name=Test','-c','user.email=test@example.test',
      '-c','commit.gpgsign=false',...args],{cwd:repo});
    await git('init','-q');
    await fs.writeFile(path.join(repo,'store.cjs'),'module.exports = {};\n');
    await git('add','--','store.cjs');
    await git('commit','-qm','Inventory fixture');
    const ref=(await git('rev-parse','HEAD')).stdout.trim();
    await fs.writeFile(path.join(source,'state.json'),'{"drafts":{"s1":{"code":"private draft text"}}}');
    await fs.writeFile(path.join(learner,'state.json'),JSON.stringify({inventoryProject:{commit:ref}}));
    await fs.writeFile(path.join(guest,'state.json'),'{"drafts":[]}');
    await run('backup',source,backup);
    const preview=await json('preview',backup,restored);
    assert.deepEqual(preview.profile.modes,['single','accounts','guests']);
    assert.deepEqual(preview.profile.accounts,{status:'readable',accounts:1});
    assert.equal(preview.passed,true);
    assert.equal(preview.integrity.basis,'manifest');
    assert.equal(preview.profile.workspaces.find(item=>item.kind==='account').commits[0].status,'available');
    assert.equal(preview.profile.workspaces.find(item=>item.kind==='guest').state,'partial');
    assert.doesNotMatch(JSON.stringify(preview),/Private learner name|restore@example|private draft text/);
    await fs.mkdir(path.join(repo,'.git','objects','info'),{recursive:true});
    await fs.writeFile(path.join(repo,'.git','objects','info','alternates'),'/other/data/objects\n');
    assert.equal((await json('inspect',source)).workspaces.find(item=>item.kind==='account').commits[0].status,'external-objects');
    await assert.rejects(fs.access(restored),{code:'ENOENT'});
    assert.equal((await json('verify',backup)).passed,true);

    const report=await json('restore',backup,restored,'--json');
    assert.equal(report.format,'devlabs-workspace-restore-1');
    assert.equal(report.destination.passed,true);
    assert.equal(report.profile.accounts.status,'readable');
    assert.equal((await json('compare',backup,restored)).unchanged,true);
    assert.equal((await json('ready',restored,'single')).passed,true);
    await assert.rejects(run('ready',restored,'accounts'),error=>{
      assert.equal(error.code,1);
      assert.ok(JSON.parse(error.stdout).issues.includes('state:guests/guest-fixture'));
      return true;
    });
    await assert.rejects(run('restore',backup,restored),/EEXIST/);
    assert.equal((await json('verify',restored)).passed,true);

    await fs.writeFile(path.join(backup,'state.json'),'{}');
    const rejected=path.join(directory,'rejected');
    await assert.rejects(run('restore',backup,rejected),error=>{
      assert.equal(JSON.parse(error.stdout).issues[0].status,'changed');
      return true;
    });
    await assert.rejects(fs.access(rejected),{code:'ENOENT'});
    assert.deepEqual((await json('compare',backup,restored)).issues,[{path:'state.json',status:'changed'}]);

    const legacy=path.join(directory,'legacy');
    const legacyReport=await json('restore',source,legacy,'--json');
    assert.equal(legacyReport.source.basis,'source-snapshot');
    assert.equal(legacyReport.destination.passed,true);
  } finally { await fs.rm(directory,{recursive:true,force:true}); }
});
