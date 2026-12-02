import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {copyWorkspace} from '../lib/workspace-copy.mjs';
import {verifyWorkspaceManifest,writeWorkspaceManifest} from '../lib/workspace-manifest.mjs';
import {inspectWorkspace,workspaceReadiness} from '../lib/workspace-inspection.mjs';
import {compareWorkspaceBackups,previewWorkspaceRestore,restoreWorkspace} from '../lib/workspace-recovery.mjs';

const execute=promisify(execFile);
async function command(bin,args,options={}) {
  const settings={...options,timeout:options.timeout||7000,maxBuffer:60000,encoding:'utf8',
    env:{PATH:process.env.PATH,LANG:'C',GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}};
  delete settings.input;
  try {
    const request=execute(bin,args,settings);
    if (options.input!==undefined) {
      request.child.stdin.on('error',()=>{});
      request.child.stdin.end(options.input);
    }
    const {stdout,stderr}=await request;
    return {code:0,output:stdout||stderr};
  } catch(error) {
    return {code:error.code,output:error.stderr||error.message};
  }
}
const json=value=>console.log(JSON.stringify(value,null,2));
const [action,source,destination,...flags]=process.argv.slice(2);
const usage='用法：workspace-copy.mjs backup|restore|preview|compare 源目录 目标目录，或 inspect|verify|ready 目录';
try {
  if (!source) throw new Error(usage);
  const from=path.resolve(source);
  if (action==='verify'&&!destination) {
    const result=await verifyWorkspaceManifest(from);
    json(result);
    if (!result.passed) process.exitCode=1;
  } else if (action==='inspect'&&!destination) {
    json(await inspectWorkspace(from,{command}));
  } else if (action==='ready'&&!flags.length) {
    const result=await workspaceReadiness(from,command,destination);
    json(result);
    if (!result.passed) process.exitCode=1;
  } else if (destination&&action==='restore'&&(!flags.length||flags.length===1&&flags[0]==='--json')) {
    const result=await restoreWorkspace(from,path.resolve(destination),{command,report:flags.length>0});
    if (flags.length) json(result);
    else console.log('恢复完成。可用新目录启动 DevLabs。');
  } else if (destination&&!flags.length&&action==='backup') {
    await copyWorkspace(from,path.resolve(destination),writeWorkspaceManifest);
    console.log('备份已写入新目录。');
  } else if (destination&&!flags.length&&action==='preview') {
    const result=await previewWorkspaceRestore(from,path.resolve(destination),command);
    json(result);
    if (!result.passed) process.exitCode=1;
  } else if (destination&&!flags.length&&action==='compare') {
    json(await compareWorkspaceBackups(from,path.resolve(destination)));
  } else {
    throw new Error(usage);
  }
} catch (error) {
  if (error.integrity) json(error.integrity);
  console.error(error.message);
  process.exitCode=1;
}
