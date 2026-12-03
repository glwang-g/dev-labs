import fs from 'node:fs/promises';
import path from 'node:path';
import {copyWorkspace,workspaceCopyPaths} from './workspace-copy.mjs';
import {compareWorkspaceEntries,inspectBackupFiles,readWorkspaceManifest,writeWorkspaceManifest} from './workspace-manifest.mjs';
import {inspectWorkspace} from './workspace-inspection.mjs';
import {inspectOrderPracticeTree,summarizeOrderPracticeTree} from './practice-workspace-inspection.mjs';
import {relocateOrderPracticeTree} from './practice-workspace-relocation.mjs';

async function sourceSnapshot(directory) {
  const manifest=await readWorkspaceManifest(directory);
  const files=await inspectBackupFiles(directory);
  return {
    manifest,
    entries:manifest?.entries||files,
    integrity:manifest?{basis:'manifest',...compareWorkspaceEntries(manifest.entries,files)}:
      {basis:'source-snapshot',passed:true,checked:files.length,issues:[]}
  };
}

export async function previewWorkspaceRestore(source,destination,command) {
  const {from,to}=await workspaceCopyPaths(source,destination);
  const exists=await fs.lstat(to).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
  const parentWritable=await fs.access(path.dirname(to),fs.constants.W_OK|fs.constants.X_OK).then(()=>true,()=>false);
  const [snapshot,profile,repositories]=await Promise.all([
    sourceSnapshot(from),inspectWorkspace(from,{command}),inspectOrderPracticeTree(from)
  ]);
  const practices=summarizeOrderPracticeTree(repositories);
  return {passed:!exists&&parentWritable&&snapshot.integrity.passed&&!practices.blocking,target:{path:to,exists,parentWritable},
    integrity:snapshot.integrity,practices,profile};
}

function integrityError(message,integrity) {
  return Object.assign(new Error(message),{integrity});
}

export async function restoreWorkspace(source,destination,{command,report=false}={}) {
  const {from,to}=await workspaceCopyPaths(source,destination);
  const [snapshot,repositories]=await Promise.all([sourceSnapshot(from),inspectOrderPracticeTree(from)]);
  if (!snapshot.integrity.passed) throw integrityError('源备份与清单不一致。',snapshot.integrity);
  const practices=summarizeOrderPracticeTree(repositories);
  if(practices.blocking)throw Object.assign(new Error('订单练习的 Git 工作树元数据不可安全恢复。'),{practices});
  let destinationIntegrity;
  let relocation;
  await copyWorkspace(from,to,async target=>{
    destinationIntegrity=compareWorkspaceEntries(snapshot.entries,await inspectBackupFiles(target));
    const restoredManifest=await readWorkspaceManifest(target);
    if (snapshot.manifest?.contents!==restoredManifest?.contents) {
      destinationIntegrity.issues.push({path:'备份清单',status:'changed'});
      destinationIntegrity.passed=false;
    }
    if (!destinationIntegrity.passed) throw integrityError('恢复目录与源备份不一致。',destinationIntegrity);
    relocation=await relocateOrderPracticeTree(target,command);
    if(relocation.changes.length){
      const byPath=new Map(relocation.changes.map(entry=>[entry.path,entry]));
      const expected=snapshot.entries.map(entry=>byPath.get(entry.path)??entry);
      destinationIntegrity=compareWorkspaceEntries(expected,await inspectBackupFiles(target));
      if(!destinationIntegrity.passed)throw integrityError('重新定位后发现预期之外的文件变化。',destinationIntegrity);
      await writeWorkspaceManifest(target);
    }
  });
  return {format:'devlabs-workspace-restore-1',at:new Date().toISOString(),target:to,
    source:snapshot.integrity,destination:destinationIntegrity,
    practices:{...relocation.after,relocated:relocation.before.needsRelocation,changedPaths:relocation.changes.map(item=>item.path)},
    ...(report?{profile:await inspectWorkspace(to,{command})}:{})};
}

export async function compareWorkspaceBackups(before,after) {
  const [previous,current,previousProfile,currentProfile]=await Promise.all([
    inspectBackupFiles(before),inspectBackupFiles(after),inspectWorkspace(before),inspectWorkspace(after)
  ]);
  const {issues}=compareWorkspaceEntries(previous,current);
  const summary=profile=>({modes:profile.modes,workspaces:profile.workspaces.length,
    practiceWorktrees:profile.workspaces.reduce((total,item)=>total+item.practices.attached+item.practices.needsRelocation,0)});
  return {unchanged:issues.length===0,previous:summary(previousProfile),current:summary(currentProfile),issues};
}
