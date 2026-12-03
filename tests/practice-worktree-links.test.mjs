import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {orderBatchWorkspace} from '../lib/order-batch-workspace.mjs';
import {orderBatchEvidence} from '../lib/order-batch-evidence.mjs';
import {inspectOrderPracticeWorkspace} from '../lib/practice-workspace-inspection.mjs';
import {inspectPracticeWorktreePointers} from '../lib/practice-worktree-links.mjs';
import {copyWorkspace} from '../lib/workspace-copy.mjs';
import {writeWorkspaceManifest} from '../lib/workspace-manifest.mjs';

const old='/original/learner/order-batch';
const root='/restored/student one/order-batch';
const lab='overlap';
const admin=path.join(old,'.git','worktrees','overlap1');
const marker={
 root,lab,forward:'gitdir: '+admin+'\n',backward:path.join(old,'.devlabs-labs',lab,'.git')+'\n',shared:'../..\n'
};

test('worktree pointer inspection identifies an internally consistent old root without resolving or following it',()=>{
 const projected=inspectPracticeWorktreePointers(marker);
 assert.deepEqual(projected,{
  status:'needs-relocation',metadata:'overlap1',
  normalized:{forward:'gitdir: '+path.join(root,'.git','worktrees','overlap1')+'\n',
   backward:path.join(root,'.devlabs-labs',lab,'.git')+'\n',shared:'../..\n'}
 });
 assert.equal(inspectPracticeWorktreePointers({root,lab,...projected.normalized}).status,'attached');
 const relative={root,lab,forward:'gitdir: ../../.git/worktrees/overlap1\n',
  backward:'../../../.devlabs-labs/overlap/.git\n',shared:'../..\n'};
 assert.equal(inspectPracticeWorktreePointers(relative).status,'attached');
});

test('worktree pointer inspection rejects external companion links and malformed path payloads',()=>{
 assert.equal(inspectPracticeWorktreePointers({...marker,backward:'/other/.devlabs-labs/overlap/.git\n'}).status,
  'inconsistent-pointer');
 assert.equal(inspectPracticeWorktreePointers({...marker,shared:'/elsewhere/.git\n'}).status,'inconsistent-pointer');
 assert.equal(inspectPracticeWorktreePointers({...marker,forward:'gitdir: /tmp/corrupt\n/nested\n'}).status,'invalid-pointer');
 assert.throws(()=>inspectPracticeWorktreePointers({...marker,lab:'../outside'}),/位置/);
});

test('worktree discovery classifies actual Git links using only files in the copied workspace',async t=>{
 const directory=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-worktree-links-')));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const source=path.join(directory,'source');
 const target=path.join(directory,'copy');
 await fs.mkdir(source);
 const practice=path.join(source,'order-batch');
 await orderBatchWorkspace.prepare(practice);
 await orderBatchWorkspace.openLab(practice,'overlap');
 const [original]=await inspectOrderPracticeWorkspace(source);
 assert.equal(original.labs[0].status,'attached');
 await copyWorkspace(source,target);
 await fs.rename(source,path.join(directory,'moved-away'));
 const [copied]=await inspectOrderPracticeWorkspace(target);
 const discovered=copied.labs[0];
 assert.equal(discovered.status,'needs-relocation');
 assert.equal(discovered.normalized.forward,'gitdir: '+path.join(target,'order-batch','.git','worktrees',discovered.metadata)+'\n');
 const metadata=path.join(target,'order-batch','.git','worktrees',discovered.metadata);
 await fs.writeFile(path.join(metadata,'HEAD'),'ref: refs/heads/not-the-lab\n');
 assert.equal((await inspectOrderPracticeWorkspace(target))[0].labs[0].status,'incorrect-branch');
});

test('full workspace restore rebinds local and account worktrees and preserves drafts and evidence after the original is gone',async t=>{
 const directory=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-restore-worktrees-')));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const source=path.join(directory,'source');
 const backup=path.join(directory,'backup');
 const restored=path.join(directory,'restored');
 const rejected=path.join(directory,'rejected');
 const account=path.join('learners','fixture-account');
 const accountRoot=path.join(source,account);
 const execute=promisify(execFile);
 const tool=fileURLToPath(new URL('../tools/workspace-copy.mjs',import.meta.url));
 const cli=(...args)=>execute(process.execPath,[tool,...args],{timeout:20000,maxBuffer:2*1024*1024});
 const json=async(...args)=>JSON.parse((await cli(...args)).stdout);
 const correct=await fs.readFile(new URL('../lib/order-batch-contract.mjs',import.meta.url),'utf8');
 await fs.mkdir(accountRoot,{recursive:true});
 for(const root of [source,accountRoot]){
  await fs.writeFile(path.join(root,'state.json'),'{}');
  await orderBatchWorkspace.prepare(path.join(root,'order-batch'));
 }
 const primary=path.join(source,'order-batch');
 const primaryLab=await orderBatchWorkspace.openLab(primary,'overlap');
 const accountLab=await orderBatchWorkspace.openLab(path.join(accountRoot,'order-batch'),'preview');
 const code=path.join(primaryLab.directory,'batch.mjs');
 await fs.writeFile(code,correct);
 const {commit}=await orderBatchWorkspace.saveDraft(primaryLab.directory);
 const assessment=await orderBatchEvidence.run(primaryLab.directory,'assessment');
 assert.equal(assessment.passed,true);
 const delivered=await orderBatchEvidence.deliver(primaryLab.directory);
 const draft=correct+'\n// Uncommitted learner note\n';
 await fs.writeFile(code,draft);
 const savedData=path.join(accountLab.directory,'data','orders.json');
 await fs.writeFile(savedData,'account-local data');
 const backupResult=await cli('backup',source,backup);
 assert.match(backupResult.stdout,/2 个练习工作树/);
 const plan=await json('preview',backup,restored);
 assert.equal(plan.passed,true);
 assert.equal(plan.practices.needsRelocation,2);
 assert.equal(plan.profile.workspaces.find(item=>item.kind==='account').practices.needsRelocation,1);
 const originalMarker=await fs.readFile(path.join(primaryLab.directory,'.git'),'utf8');
 const originalManifest=await fs.readFile(path.join(backup,'.devlabs-backup-manifest.json'),'utf8');
 await fs.rename(source,path.join(directory,'original-moved-away'));
 const result=await json('restore',backup,restored,'--json');
 assert.equal(result.practices.relocated,2);
 assert.equal(result.practices.attached,2);
 assert.equal(result.practices.changedPaths.length,4);
 assert.equal(result.destination.passed,true);
 assert.equal((await json('verify',restored)).passed,true);
 assert.equal((await json('ready',restored,'single')).passed,true);
 assert.equal(await fs.readFile(path.join(backup,'.devlabs-backup-manifest.json'),'utf8'),originalManifest);
 assert.equal(await fs.readFile(path.join(directory,'original-moved-away','order-batch','.devlabs-labs','overlap','.git'),'utf8'),
  originalMarker);
 const restoredRepository=path.join(restored,'order-batch');
 const restoredLab=await orderBatchWorkspace.openLab(restoredRepository,'overlap');
 assert.equal(await fs.readFile(path.join(restoredLab.directory,'batch.mjs'),'utf8'),draft);
 assert.equal((await orderBatchWorkspace.inspectDraft(restoredLab.directory)).commit,commit);
 assert.deepEqual((await orderBatchEvidence.read(restoredRepository)).records,[assessment,delivered]);
 assert.equal(await fs.readFile(path.join(restored,account,'order-batch','.devlabs-labs','preview','data','orders.json'),'utf8'),
  'account-local data');
 const advanced=await orderBatchWorkspace.saveDraft(restoredLab.directory);
 assert.notEqual(advanced.commit,commit);

 const damaged=path.join(directory,'damaged');
 await copyWorkspace(backup,damaged);
 const damagedLab=path.join(damaged,'order-batch','.devlabs-labs','overlap','.git');
 await fs.writeFile(damagedLab,'gitdir: /unrelated/.git/worktrees/missing\n');
 await writeWorkspaceManifest(damaged);
 await assert.rejects(cli('preview',damaged,rejected),error=>{
  const report=JSON.parse(error.stdout);
  return report.integrity.passed&&!report.passed&&report.practices.blocking>0;
 });
 await assert.rejects(cli('restore',damaged,rejected),/不可安全恢复/);
 await assert.rejects(fs.access(rejected),{code:'ENOENT'});
});
