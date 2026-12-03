import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {runLocalCommand} from './local-command.mjs';
import {practiceWorkspaceLayout} from './practice-deliveries.mjs';
import {inspectOrderPracticeTree,summarizeOrderPracticeTree} from './practice-workspace-inspection.mjs';

async function verifyCheckout(command,root,worktree,admin,branch){
 async function verify(args,expected){
  const result=await command('git',args,{cwd:worktree,timeout:5000,env:{
   GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'
  }});
  const value=result.output.trim();
  if(result.code!==0||!(expected instanceof RegExp?expected.test(value):value===expected)){
   throw new Error('重新定位后的 Git 工作树未通过核对。');
  }
 }
 await verify(['rev-parse','--show-toplevel'],worktree);
 await verify(['rev-parse','--absolute-git-dir'],admin);
 await verify(['rev-parse','--path-format=absolute','--git-common-dir'],path.join(root,'.git'));
 await verify(['symbolic-ref','HEAD'],'refs/heads/'+branch);
 await verify(['rev-parse','--verify','HEAD^{commit}'],/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
}

export async function relocateOrderPracticeTree(directory,command=runLocalCommand){
 const canonical=await fs.realpath(directory);
 const repositories=await inspectOrderPracticeTree(canonical);
 const before=summarizeOrderPracticeTree(repositories);
 if(before.blocking)throw Object.assign(new Error('订单练习的 Git 工作树元数据不可安全恢复。'),{practices:before});
 const changes=[];
 for(const {scope,track,labs} of repositories){
  const root=path.join(canonical,scope,track);
  const {branchPrefix}=practiceWorkspaceLayout(track);
  for(const entry of labs){
   const worktree=path.join(root,'.devlabs-labs',entry.lab);
   const admin=path.join(root,'.git','worktrees',entry.metadata);
   if(entry.status==='needs-relocation'){
    const markers=[
     [path.join(worktree,'.git'),entry.normalized.forward],
     [path.join(admin,'gitdir'),entry.normalized.backward],
     [path.join(admin,'commondir'),entry.normalized.shared]
    ];
    for(const [file,value] of markers){
     const bytes=Buffer.from(value,'utf8');
     if((await fs.readFile(file)).equals(bytes))continue;
     await fs.writeFile(file,bytes);
     changes.push({path:path.relative(canonical,file).split(path.sep).join('/'),kind:'file',bytes:bytes.length,
      sha256:createHash('sha256').update(bytes).digest('hex')});
    }
   }
   await verifyCheckout(command,root,worktree,admin,branchPrefix+entry.lab);
  }
 }
 const after=summarizeOrderPracticeTree(await inspectOrderPracticeTree(canonical));
 if(after.blocking||after.needsRelocation)throw new Error('恢复目录仍含有未正确定位的订单练习工作树。');
 return {before,after,changes};
}
