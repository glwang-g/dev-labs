import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export const manifestName='.devlabs-backup-manifest.json';

export async function inspectBackupFiles(directory) {
  const entries=[];
  async function visit(parts) {
    const root=path.join(directory,...parts);
    for (const name of (await fs.readdir(root)).sort()) {
      if (!parts.length&&name===manifestName) continue;
      const current=[...parts,name];
      const target=path.join(directory,...current);
      const stat=await fs.lstat(target);
      const relative=current.join('/');
      if (stat.isDirectory()) {
        entries.push({path:relative,kind:'directory'});
        await visit(current);
      } else if (stat.isFile()) {
        const digest=createHash('sha256');
        let bytes=0;
        for await (const chunk of createReadStream(target)) {
          bytes+=chunk.length;
          digest.update(chunk);
        }
        entries.push({path:relative,kind:'file',bytes,sha256:digest.digest('hex')});
      } else throw new Error('备份目录含有无法校验的特殊文件。');
    }
  }
  await visit([]);
  return entries;
}

export async function writeWorkspaceManifest(directory,now=Date.now()) {
  const manifest={format:'devlabs-workspace-backup-1',at:new Date(now).toISOString(),
    entries:await inspectBackupFiles(directory)};
  await fs.writeFile(path.join(directory,manifestName),JSON.stringify(manifest,null,2)+'\n',{mode:0o600});
  await fs.chmod(path.join(directory,manifestName),0o600);
  return manifest;
}

export async function readWorkspaceManifest(directory) {
  const file=path.join(directory,manifestName);
  const item=await fs.lstat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if (!item) return null;
  if (!item.isFile()) throw new Error('备份缺少可读取的清单。');
  const contents=await fs.readFile(file,'utf8');
  let manifest;
  try { manifest=JSON.parse(contents); }
  catch { throw new Error('备份清单格式无效。'); }
  if (manifest?.format!=='devlabs-workspace-backup-1'||!Array.isArray(manifest.entries)||
      !manifest.entries.every(entry=>typeof entry?.path==='string'&&entry.path.split('/').every(part=>
        part&&part!=='.'&&part!=='..')&&(entry.kind==='directory'||entry.kind==='file'&&
        Number.isSafeInteger(entry.bytes)&&entry.bytes>=0&&typeof entry.sha256==='string'&&/^[0-9a-f]{64}$/.test(entry.sha256)))) {
    throw new Error('备份清单格式无效。');
  }
  const expected=new Map(manifest.entries.map(entry=>[entry.path,entry]));
  if (expected.size!==manifest.entries.length) throw new Error('备份清单包含重复路径。');
  return {...manifest,contents};
}

export function compareWorkspaceEntries(before,after) {
  const expected=new Map(before.map(entry=>[entry.path,entry]));
  const actual=new Map(after.map(entry=>[entry.path,entry]));
  const issues=[];
  for (const [file,entry] of expected) {
    const found=actual.get(file);
    if (!found) issues.push({path:file,status:'missing'});
    else if (found.kind!==entry.kind||found.bytes!==entry.bytes||found.sha256!==entry.sha256) {
      issues.push({path:file,status:'changed'});
    }
  }
  for (const file of actual.keys()) {
    if (!expected.has(file)) issues.push({path:file,status:'added'});
  }
  return {passed:issues.length===0,checked:expected.size,issues};
}

export async function verifyWorkspaceManifest(directory) {
  const manifest=await readWorkspaceManifest(directory);
  if (!manifest) throw new Error('备份缺少可读取的清单。');
  return compareWorkspaceEntries(manifest.entries,await inspectBackupFiles(directory));
}
