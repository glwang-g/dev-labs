import fs from 'node:fs/promises';
import path from 'node:path';
import {copyWorkspace,workspaceCopyPaths} from './workspace-copy.mjs';
import {compareWorkspaceEntries,inspectBackupFiles,readWorkspaceManifest} from './workspace-manifest.mjs';
import {inspectWorkspace} from './workspace-inspection.mjs';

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
  const [snapshot,profile]=await Promise.all([sourceSnapshot(from),inspectWorkspace(from,{command})]);
  return {passed:!exists&&parentWritable&&snapshot.integrity.passed,target:{path:to,exists,parentWritable},
    integrity:snapshot.integrity,profile};
}

function integrityError(message,integrity) {
  return Object.assign(new Error(message),{integrity});
}

export async function restoreWorkspace(source,destination,{command,report=false}={}) {
  const {from,to}=await workspaceCopyPaths(source,destination);
  const snapshot=await sourceSnapshot(from);
  if (!snapshot.integrity.passed) throw integrityError('源备份与清单不一致。',snapshot.integrity);
  let destinationIntegrity;
  await copyWorkspace(from,to,async target=>{
    destinationIntegrity=compareWorkspaceEntries(snapshot.entries,await inspectBackupFiles(target));
    const restoredManifest=await readWorkspaceManifest(target);
    if (snapshot.manifest?.contents!==restoredManifest?.contents) {
      destinationIntegrity.issues.push({path:'备份清单',status:'changed'});
      destinationIntegrity.passed=false;
    }
    if (!destinationIntegrity.passed) throw integrityError('恢复目录与源备份不一致。',destinationIntegrity);
  });
  return {format:'devlabs-workspace-restore-1',at:new Date().toISOString(),target:to,
    source:snapshot.integrity,destination:destinationIntegrity,
    ...(report?{profile:await inspectWorkspace(to,{command})}:{})};
}

export async function compareWorkspaceBackups(before,after) {
  const [previous,current,previousProfile,currentProfile]=await Promise.all([
    inspectBackupFiles(before),inspectBackupFiles(after),inspectWorkspace(before),inspectWorkspace(after)
  ]);
  const {issues}=compareWorkspaceEntries(previous,current);
  return {unchanged:issues.length===0,previous:{modes:previousProfile.modes,workspaces:previousProfile.workspaces.length},
    current:{modes:currentProfile.modes,workspaces:currentProfile.workspaces.length},issues};
}
