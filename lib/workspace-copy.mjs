import fs from 'node:fs/promises';
import path from 'node:path';

async function optionalStat(target) {
  return fs.lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
}

export async function workspaceCopyPaths(source,destination) {
  const from = await fs.realpath(source);
  const to = path.join(await fs.realpath(path.dirname(destination)), path.basename(destination));
  const relative=path.relative(from,to);
  if (!relative||!path.isAbsolute(relative)&&relative.split(path.sep)[0]!=='..') {
    throw new Error('目标不能位于源数据目录中。');
  }
  return {from,to};
}

// The caller owns exclusive access to the source for the duration of the copy.
export async function copyWorkspace(source, destination, finish) {
  const {from,to}=await workspaceCopyPaths(source,destination);
  await fs.mkdir(to, {mode:0o700});
  try {
    const options={
      recursive:true, force:false, errorOnExist:true,
      filter:async file => {
        const stat = await fs.lstat(file);
        if (!stat.isDirectory() && !stat.isFile()) throw new Error('数据目录含有无法独立恢复的特殊文件。');
        return true;
      }
    };
    for (const entry of await fs.readdir(from)) {
      await fs.cp(path.join(from,entry),path.join(to,entry),options);
    }
    await fs.chmod(to,0o700);
    await finish?.(to);
  } catch (error) {
    await fs.rm(to,{recursive:true,force:true});
    throw error;
  }
}

export async function importGuestWorkspace(source, destination, guestId) {
  const marker='.devlabs-imported-guest';
  const previous=await optionalStat(path.join(destination,marker));
  if (previous?.isFile() && await fs.readFile(path.join(destination,marker),'utf8')===guestId) return;
  if (await optionalStat(destination)) throw new Error('此账号已有工作区，请在空账号中迁移，匿名练习仍保留。');
  await fs.mkdir(path.dirname(destination),{recursive:true,mode:0o700});
  await copyWorkspace(source,destination,to=>fs.writeFile(path.join(to,marker),guestId,{mode:0o600,flag:'wx'}));
}

export async function workspaceContents(directory) {
  const state = await optionalStat(path.join(directory,'state.json'));
  const saved = state?.isFile() ? JSON.parse(await fs.readFile(path.join(directory,'state.json'),'utf8')) : null;
  return {
    attempts:(saved?.attempts||[]).length+(saved?.route?.attempts||[]).length,
    clubStep:saved?.clubProject?.step??null,
    hasRoute:Boolean(saved?.route),
    hasClubRepository:Boolean((await optionalStat(path.join(directory,'club-signup','.git')))?.isDirectory()),
    hasOrderRepository:Boolean((await optionalStat(path.join(directory,'order-service','.git')))?.isDirectory()),
    hasInventoryRepository:Boolean((await optionalStat(path.join(directory,'inventory-transfer','.git')))?.isDirectory())
  };
}
