import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runLocalCommand} from './local-command.mjs';
import {orderLaunchLabs} from './curriculum.mjs';
const starter=fileURLToPath(new URL('../templates/order-launch/',import.meta.url));

async function git(directory,...args){
 const result=await runLocalCommand('git',['-c','user.name=DevLabs','-c','user.email=devlabs@localhost',
  '-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd:directory});
 if(result.code!==0)throw new Error(result.output.trim()||'Git 操作失败。');
 return result.output.trim();
}

export async function prepareLaunchRepository(directory){
 await fs.mkdir(directory,{mode:0o700});
 await fs.mkdir(path.join(directory,'data'));
 for(const file of ['config.mjs','start.mjs','store.mjs','.gitignore','README.md']){
  await fs.copyFile(path.join(starter,file),path.join(directory,file));
 }
 await git(directory,'init','-q');
 await git(directory,'add','--','.');
 await git(directory,'commit','-qm','Initial order launch exercise');
}

export async function launchRepository(directory){
 const root=await fs.realpath(directory);
 if(await git(root,'rev-parse','--show-toplevel')!==root)throw new Error('请选择练习仓库的根目录。');
 const baseline=await git(root,'rev-list','--max-parents=0','HEAD');
 if(!/^[a-f0-9]{40,64}$/.test(baseline)||
    await git(root,'show','-s','--format=%s',baseline)!=='Initial order launch exercise'){
  throw new Error('请选择订单服务启动练习仓库。');
 }
 return {root,baseline};
}

export async function openLaunchLab(directory,id){
 const index=orderLaunchLabs.findIndex(lab=>lab.id===id);
 if(index<0)throw new Error('未知 Lab。');
 const {root,baseline}=await launchRepository(directory);
 const holder=path.join(root,'.devlabs-labs');
 await fs.mkdir(holder,{recursive:true});
 if(await fs.realpath(holder)!==holder)throw new Error('Lab 工作目录不能是链接。');
 const worktree=path.join(holder,id);
 try{
  const stat=await fs.lstat(worktree);
  if(!stat.isDirectory()||await git(worktree,'symbolic-ref','--short','HEAD')!=='devlabs-launch-'+id||
      await git(worktree,'rev-parse','--path-format=absolute','--git-common-dir')!==path.join(root,'.git')){
   throw new Error('同名目录不是此 Lab 的练习工作区。');
  }
 }catch(error){
  if(error.code!=='ENOENT')throw error;
  const branch='devlabs-launch-'+id;
  if(await git(root,'branch','--list',branch)){
   await git(root,'worktree','add',worktree,branch);
  }else{
   const previous=index>0?'devlabs-launch-'+orderLaunchLabs[index-1].id:null;
   const start=previous&&await git(root,'branch','--list',previous)?previous:baseline;
   await git(root,'worktree','add','-b',branch,worktree,start);
  }
 }
 await fs.mkdir(path.join(worktree,'data'),{recursive:true});
 return {directory:worktree,...orderLaunchLabs[index]};
}

export async function saveLaunchDraft(directory){
 const {root}=await launchRepository(directory);
 const branch=await git(root,'symbolic-ref','--short','HEAD');
 if(!orderLaunchLabs.some(({id})=>branch==='devlabs-launch-'+id))throw new Error('请在 Lab 工作区内保存草稿。');
 const differences=await git(root,'status','--porcelain','--','config.mjs');
 if(differences)await git(root,'commit','-qm','Save '+branch.slice('devlabs-launch-'.length)+' draft','--only','--','config.mjs');
 return {commit:await git(root,'rev-parse','HEAD'),saved:Boolean(differences)};
}

export async function inspectLaunchDraft(directory){
 const {root}=await launchRepository(directory);
 const branch=await git(root,'symbolic-ref','--short','HEAD');
 const lab=orderLaunchLabs.find(({id})=>branch==='devlabs-launch-'+id);
 if(!lab)throw new Error('请选择一个 Lab 工作区。');
 const file=path.join(root,'config.mjs');
 const stat=await fs.lstat(file);
 if(!stat.isFile()||stat.size>16000)throw new Error('config.mjs 必须是最多 16000 字节的普通文件。');
 const source=await fs.readFile(file,'utf8');
 return {source,lab:lab.id,commit:await git(root,'rev-parse','HEAD'),
  committed:!await git(root,'status','--porcelain','--','config.mjs')};
}

export async function launchEvidenceDirectory(directory){
 const {root}=await launchRepository(directory);
 const common=await git(root,'rev-parse','--path-format=absolute','--git-common-dir');
 return path.join(common,'devlabs-launch-evidence');
}

export async function inspectLaunchDelivery(directory){
 const {root,baseline}=await launchRepository(directory);
 const draft=await inspectLaunchDraft(root);
 if(draft.lab!=='instances'||await git(root,'status','--porcelain')){
  throw new Error('请保存多实例 Lab，并核对工作树没有待提交文件。');
 }
 const changes=await git(root,'diff','--name-only',baseline,draft.commit);
 if(changes!=='config.mjs')throw new Error('交付应保留原始启动器和数据模块，只提交配置实现。');
 return draft;
}
