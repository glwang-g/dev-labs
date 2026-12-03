import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createProjectEvidence} from './project-evidence.mjs';
import {inspectPython} from './runtime-preflight.mjs';
import {inspectOrderPracticeWorkspace,summarizeOrderPracticeTree} from './practice-workspace-inspection.mjs';

const repositories=['order-service','club-signup','inventory-transfer','inventory-repair','inventory-retest','inventory-port'];
const optionalStat=target=>fs.lstat(target).catch(error=>{
  if (['ENOENT','ENOTDIR'].includes(error.code)) return null;
  throw error;
});
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

async function checkAccounts(directory) {
  const file=path.join(directory,'accounts.sqlite');
  const info=await optionalStat(file);
  if (!info) return {status:'absent'};
  if (!info.isFile()) return {status:'invalid'};
  const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-accounts-inspect-'));
  let database;
  try {
    const snapshot=path.join(temporary,'accounts.sqlite');
    await fs.copyFile(file,snapshot);
    const wal=await optionalStat(file+'-wal');
    if (wal) {
      if (!wal.isFile()) return {status:'invalid'};
      await fs.copyFile(file+'-wal',snapshot+'-wal');
    }
    const {DatabaseSync}=await import('node:sqlite');
    database=new DatabaseSync(snapshot,{readOnly:true});
    const ok=Object.values(database.prepare('PRAGMA quick_check(1)').get()||{})[0]==='ok';
    const schema=database.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row=>row.name);
    if (!ok||!['accounts','relationships','sessions'].every(name=>schema.includes(name))) return {status:'invalid'};
    database.prepare('SELECT id,email,name,role,secret FROM accounts LIMIT 0').all();
    database.prepare('SELECT id,student,teacher,sender,status,created,changed FROM relationships LIMIT 0').all();
    database.prepare('SELECT digest,account,guest,expires FROM sessions LIMIT 0').all();
    const count=database.prepare('SELECT count(*) AS total FROM accounts').get().total;
    return {status:'readable',accounts:count};
  } catch {
    return {status:'invalid'};
  } finally {
    database?.close();
    await fs.rm(temporary,{recursive:true,force:true});
  }
}

function draftChecks(state) {
  const issues=[];
  function container(value,key,valid) {
    if (value!==undefined&&value!==null&&!valid(value)) issues.push(key);
  }
  container(state.drafts,'drafts',record);
  container(state.attempts,'attempts',Array.isArray);
  container(state.route,'route',record);
  container(state.route?.labSessions,'route.labSessions',record);
  container(state.teaching,'teaching',record);
  for (const [key,session] of Object.entries(state.route?.labSessions||{})) {
    container(session?.draft,'route.labSessions.'+key+'.draft',record);
    container(session?.projectDrafts,'route.labSessions.'+key+'.projectDrafts',record);
  }
  container(state.inventoryRetest?.draft,'inventoryRetest.draft',
    value=>record(value)&&typeof value.code==='string'&&typeof value.regression==='string');
  container(state.inventoryRetest?.revisionDraft?.draft,'inventoryRetest.revisionDraft.draft',
    value=>record(value)&&typeof value.code==='string'&&typeof value.regression==='string');
  container(state.inventoryPort?.draft,'inventoryPort.draft',
    value=>record(value)&&typeof value['inventory.py']==='string'&&typeof value['policy.py']==='string');
  return issues;
}

async function storedWorkspace(directory,kind,name,command) {
  const files=await Promise.all(repositories.map(async repo=>{
    const target=path.join(directory,repo);
    const info=await optionalStat(target);
    if (!info) return null;
    if (!info.isDirectory()) return {name:repo,status:'invalid'};
    const git=await optionalStat(path.join(target,'.git'));
    return {name:repo,status:git?.isDirectory()?'present':'metadata-missing'};
  }));
  const practices=summarizeOrderPracticeTree(await inspectOrderPracticeWorkspace(directory));
  const repos=files.filter(Boolean);
  const file=path.join(directory,'state.json');
  const stat=await optionalStat(file);
  const summary={kind,path:name,repositories:repos,commits:[],practices};
  if (!stat) return {...summary,state:repos.length||practices.repositories.length?'missing':'uninitialized'};
  if (!stat.isFile()) return {...summary,state:'unreadable'};
  let value;
  try { value=JSON.parse(await fs.readFile(file,'utf8')); }
  catch { return {...summary,state:'unreadable'}; }
  if (!record(value)) return {...summary,state:'invalid'};
  const invalidFields=draftChecks(value);
  if (command) {
    try { summary.commits=(await createProjectEvidence({directory,command,portable:true})(value,{verify:true})).commits; }
    catch { summary.commitCheck='unavailable'; }
  }
  return {...summary,state:invalidFields.length?'partial':'readable',invalidFields,
    attempts:(Array.isArray(value.attempts)?value.attempts.length:0)+
      (Array.isArray(value.route?.attempts)?value.route.attempts.length:0),
    drafts:record(value.drafts)?Object.keys(value.drafts).length:0,
    requiresPython:Boolean(value.inventoryPort)};
}

export async function inspectWorkspace(input,{command}={}) {
  const directory=await fs.realpath(input);
  const accounts=await checkAccounts(directory);
  const workspaces=[];
  const directories=[];
  const local=await storedWorkspace(directory,'single','.',command);
  if (local.state!=='uninitialized') workspaces.push(local);
  for (const [name,kind] of [['learners','account'],['guests','guest']]) {
    const root=path.join(directory,name);
    const info=await optionalStat(root);
    if (!info) continue;
    if (!info.isDirectory()) {
      directories.push({path:name,status:'invalid'});
      continue;
    }
    for (const entry of await fs.readdir(root,{withFileTypes:true})) {
      if (entry.isDirectory()) workspaces.push(await storedWorkspace(path.join(root,entry.name),kind,name+'/'+entry.name,command));
      else if (!entry.name.startsWith('.')) directories.push({path:name+'/'+entry.name,status:'invalid'});
    }
  }
  const modes=[];
  if (local.state!=='uninitialized') modes.push('single');
  if (accounts.status!=='absent'||workspaces.some(item=>item.kind==='account')) modes.push('accounts');
  if (workspaces.some(item=>item.kind==='guest')) modes.push('guests');
  return {modes,accounts,workspaces,directories};
}

export async function workspaceReadiness(directory,command,requestedMode) {
  const profile=await inspectWorkspace(directory,{command});
  if (requestedMode&&!['single','accounts'].includes(requestedMode)) throw new Error('启动模式应为 single 或 accounts。');
  const mode=requestedMode||(profile.modes.some(item=>['accounts','guests'].includes(item))?'accounts':'single');
  const [major,minor]=process.versions.node.split('.').map(Number);
  const git=await command('git',['--version'],{timeout:2500});
  const python=await inspectPython(command);
  const issues=[];
  const canWrite=(target,flags=fs.constants.W_OK|fs.constants.X_OK)=>fs.access(target,flags).then(()=>true,()=>false);
  if (!(major>25||major===25&&minor>=8)) issues.push('node-version');
  if (git.code!==0) issues.push('git-unavailable');
  if (mode==='accounts'&&profile.accounts.status!=='readable') issues.push('account-database');
  else if (mode==='accounts'&&!await canWrite(path.join(directory,'accounts.sqlite'),fs.constants.W_OK)) {
    issues.push('account-database-not-writable');
  }
  for (const item of profile.workspaces) {
    if ((mode==='single')!==(item.kind==='single')) continue;
    if (!['readable','uninitialized'].includes(item.state)) issues.push('state:'+item.path);
    if(item.practices.blocking||item.practices.needsRelocation)issues.push('practice-worktrees:'+item.path);
    const workspace=path.join(directory,item.path);
    if (!await canWrite(workspace)) issues.push('workspace-not-writable:'+item.path);
    const order=path.join(workspace,'order-service');
    for (const target of [order,path.join(order,'data')]) {
      const info=await optionalStat(target);
      if (info&&(!info.isDirectory()||!await canWrite(target))) issues.push('order-directory:'+path.relative(directory,target));
    }
  }
  for (const item of mode==='accounts'?profile.directories:[]) issues.push('directory:'+item.path);
  const writable=await canWrite(directory);
  if (!writable) issues.push('directory-not-writable');
  return {passed:issues.length===0,mode,node:process.versions.node,git:git.code===0?git.output.trim():null,python,
    pythonNeeded:profile.workspaces.some(item=>item.requiresPython),issues,profile};
}
