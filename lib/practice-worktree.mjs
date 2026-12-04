import fs from 'node:fs/promises';
import path from 'node:path';
import {runLocalCommand} from './local-command.mjs';
import {createHash} from 'node:crypto';

function gitResult(directory,...args){
 return runLocalCommand('git',['-c','user.name=DevLabs','-c','user.email=devlabs@localhost',
  '-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd:directory});
}

async function git(directory,...args){
 const result=await gitResult(directory,...args);
 if(result.code!==0)throw new Error(result.output.trim()||'Git 操作失败。');
 return result.output.trim();
}

export function createPracticeWorktree({starter,files,sharedFiles={},baselineFiles=[],initialMessage,labs,branchPrefix,editable,evidenceName}){
 async function prepare(directory,artifacts={}){
  if(baselineFiles.some(name=>typeof artifacts[name]!=='string'))throw new Error('缺少练习基线文件。');
  await fs.mkdir(directory,{mode:0o700});
  await fs.mkdir(path.join(directory,'data'));
  for(const file of files){
   await fs.copyFile(path.join(starter,file),path.join(directory,file));
  }
  for(const [name,source] of Object.entries(sharedFiles)){
   await fs.copyFile(source,path.join(directory,name));
  }
  for(const name of baselineFiles){
   await fs.writeFile(path.join(directory,name),artifacts[name],{flag:'wx'});
  }
  await git(directory,'init','-q');
  await git(directory,'add','--','.');
  await git(directory,'commit','-qm',initialMessage);
 }

 async function repository(directory){
  const root=await fs.realpath(directory);
  if(await git(root,'rev-parse','--show-toplevel')!==root)throw new Error('请选择练习仓库的根目录。');
  const baseline=await git(root,'rev-list','--max-parents=0','HEAD');
  if(!/^[a-f0-9]{40,64}$/.test(baseline)||
     await git(root,'show','-s','--format=%s',baseline)!==initialMessage){
   throw new Error('请选择对应的工程练习仓库。');
  }
  return {root,baseline};
 }

 async function openLab(directory,id){
  const index=labs.findIndex(lab=>lab.id===id);
  if(index<0)throw new Error('未知 Lab。');
  const {root,baseline}=await repository(directory);
  const holder=path.join(root,'.devlabs-labs');
  await fs.mkdir(holder,{recursive:true});
  if(await fs.realpath(holder)!==holder)throw new Error('Lab 工作目录不能是链接。');
  const worktree=path.join(holder,id);
  try{
   const stat=await fs.lstat(worktree);
   if(!stat.isDirectory()||await git(worktree,'symbolic-ref','--short','HEAD')!==branchPrefix+id||
       await git(worktree,'rev-parse','--path-format=absolute','--git-common-dir')!==path.join(root,'.git')){
    throw new Error('同名目录不是此 Lab 的练习工作区。');
   }
  }catch(error){
   if(error.code!=='ENOENT')throw error;
   const branch=branchPrefix+id;
   if(await git(root,'branch','--list',branch)){
    await git(root,'worktree','add',worktree,branch);
   }else{
    const previous=index>0?branchPrefix+labs[index-1].id:null;
    const start=previous&&await git(root,'branch','--list',previous)?previous:baseline;
    await git(root,'worktree','add','-b',branch,worktree,start);
   }
  }
  await fs.mkdir(path.join(worktree,'data'),{recursive:true});
  return {directory:worktree,...labs[index]};
 }

 async function saveDraft(directory){
  const {root}=await repository(directory);
  const branch=await git(root,'symbolic-ref','--short','HEAD');
  if(!labs.some(({id})=>branch===branchPrefix+id))throw new Error('请在 Lab 工作区内保存草稿。');
  const differences=await git(root,'status','--porcelain','--',editable);
  if(differences)await git(root,'commit','-qm','Save '+branch.slice(branchPrefix.length)+' draft','--only','--',editable);
  return {commit:await git(root,'rev-parse','HEAD'),saved:Boolean(differences)};
 }

 async function inspectDraft(directory){
  const {root,baseline}=await repository(directory);
  const branch=await git(root,'symbolic-ref','--short','HEAD');
  const lab=labs.find(({id})=>branch===branchPrefix+id);
  if(!lab)throw new Error('请选择一个 Lab 工作区。');
  const file=path.join(root,editable);
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size>16000)throw new Error(editable+' 必须是最多 16000 字节的普通文件。');
  const source=await fs.readFile(file,'utf8');
  const commit=await git(root,'rev-parse','HEAD');
  const blob=await git(root,'rev-parse',commit+':'+editable);
  const bytes=Buffer.from(source);
  const actual=createHash(blob.length===64?'sha256':'sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  return {source,lab:lab.id,commit,...await baselineArtifacts(root,baseline),
   committed:blob===actual&&!await git(root,'status','--porcelain','--',editable)};
 }

 async function baselineArtifacts(root,baseline){
  if(!baselineFiles.length)return {};
  const artifacts=await Promise.all(baselineFiles.map(async name=>{
   const result=await gitResult(root,'cat-file','blob',baseline+':'+name);
   if(result.code!==0)throw new Error('无法读取练习基线文件。');
   return [name,result.output];
  }));
  return {artifacts:Object.fromEntries(artifacts)};
 }

 async function evidenceDirectory(directory){
  const {root}=await repository(directory);
  const common=await git(root,'rev-parse','--path-format=absolute','--git-common-dir');
  return path.join(common,evidenceName);
 }

 async function baselineSource(directory){
  const {root,baseline}=await repository(directory);
  return {baseline,source:await git(root,'show',baseline+':'+editable)};
 }

 async function inspectDelivery(directory){
  const {root,baseline}=await repository(directory);
  const draft=await inspectDraft(root);
  if(draft.lab!==labs.at(-1).id||await git(root,'status','--porcelain')){
   throw new Error('请保存最后一个 Lab，并核对工作树没有待提交文件。');
  }
  const changes=await git(root,'diff','--name-only',baseline,draft.commit);
  if(changes!==editable)throw new Error('交付应保留支持文件，只修改 '+editable+'。');
  return draft;
 }

 async function inspectDeliveredRevision(directory,commit,revision){
  if(typeof commit!=='string'||!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)||
     typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)){
   throw new Error('需要完整提交号和验收摘要。');
  }
  const {root,baseline}=await repository(directory);
  const object=await gitResult(root,'cat-file','-t',commit);
  if(object.code!==0)return {status:object.code===128?'commit-missing':'unavailable',baseline};
  if(object.output.trim()!=='commit')return {status:'commit-missing',baseline};
  const ancestry=await gitResult(root,'merge-base','--is-ancestor',baseline,commit);
  if(ancestry.code!==0)return {status:ancestry.code===1?'outside-baseline':'unavailable',baseline};
  const changed=await git(root,'diff','--no-ext-diff','--no-textconv','--name-only',baseline,commit,'--');
  if(changed!==editable)return {status:'changed-support',baseline};
  const objectPath=commit+':'+editable;
  const bytes=Number(await git(root,'cat-file','-s',objectPath));
  if(bytes>16000)return {status:'source-mismatch',baseline};
  const sourceResult=await gitResult(root,'cat-file','blob',objectPath);
  if(sourceResult.code!==0)return {status:'unavailable',baseline};
  const source=sourceResult.output;
  if(createHash('sha256').update(source).digest('hex')!==revision)return {status:'source-mismatch',baseline};
  const diff=await gitResult(root,'diff','--no-ext-diff','--no-textconv',baseline,commit,'--',editable);
  return {status:'verified',baseline,filename:editable,source,...await baselineArtifacts(root,baseline),
   diff:diff.code===0?diff.output:null};
 }

 async function compareDeliveredRevisions(directory,first,second){
  const [left,right]=await Promise.all([
   inspectDeliveredRevision(directory,first.commit,first.revision),
   inspectDeliveredRevision(directory,second.commit,second.revision)
  ]);
  if(left.status!=='verified'||right.status!=='verified')return {left:left.status,right:right.status,diff:null};
  const {root}=await repository(directory);
  const result=await gitResult(root,'diff','--no-ext-diff','--no-textconv',first.commit,second.commit,'--',editable);
  return {left:left.status,right:right.status,diff:result.code===0?result.output:null};
 }
 const portableLayout={files:[...files,...Object.keys(sharedFiles),...baselineFiles],initialMessage,editable,branchPrefix,
  finalBranch:branchPrefix+labs.at(-1).id,evidenceName};
 return {prepare,repository,openLab,saveDraft,inspectDraft,evidenceDirectory,baselineSource,inspectDelivery,portableLayout,
  inspectDeliveredRevision,compareDeliveredRevisions};
}
