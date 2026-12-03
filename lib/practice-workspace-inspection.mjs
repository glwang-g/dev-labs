import fs from 'node:fs/promises';
import path from 'node:path';
import {practiceWorkspaceLayout} from './practice-deliveries.mjs';
import {practiceCatalog} from './practice-journey.mjs';
import {inspectPracticeWorktreePointers,practiceWorktreeMetadataName} from './practice-worktree-links.mjs';

const optionalStat=filename=>fs.lstat(filename).catch(error=>{
 if(error.code==='ENOENT'||error.code==='ENOTDIR')return null;
 throw error;
});

async function marker(filename){
 const info=await optionalStat(filename);
 if(!info?.isFile()||info.size>8192)return null;
 return fs.readFile(filename,'utf8');
}

async function inspectLab(root,track,lab,prefix){
 const directory=path.join(root,'.devlabs-labs',lab);
 const info=await optionalStat(directory);
 if(!info)return null;
 const summary={track,lab};
 if(!info.isDirectory())return {...summary,status:'invalid-directory'};
 const forward=await marker(path.join(directory,'.git'));
 const name=practiceWorktreeMetadataName(root,lab,forward);
 if(!name)return {...summary,status:'invalid-pointer'};
 const metadata=path.join(root,'.git','worktrees',name);
 if(!(await optionalStat(metadata))?.isDirectory())return {...summary,status:'metadata-missing'};
 const [head,backward,shared]=await Promise.all([
  marker(path.join(metadata,'HEAD')),marker(path.join(metadata,'gitdir')),marker(path.join(metadata,'commondir'))
 ]);
 if(head?.trimEnd()!=='ref: refs/heads/'+prefix+lab)return {...summary,status:'incorrect-branch'};
 const pointers=inspectPracticeWorktreePointers({root,lab,forward,backward,shared});
 if(!pointers.normalized)return {...summary,status:pointers.status};
 return {...summary,...pointers};
}

export async function inspectOrderPracticeWorkspace(directory){
 const canonical=await fs.realpath(directory);
 const results=await Promise.all(Object.entries(practiceCatalog).map(async([track,{labs}])=>{
  const root=path.join(canonical,track);
  const info=await optionalStat(root);
  if(!info)return null;
  const summary={track,labs:[]};
  if(!info.isDirectory())return {...summary,status:'invalid-directory'};
  if(!(await optionalStat(path.join(root,'.git')))?.isDirectory())return {...summary,status:'metadata-missing'};
  if(await optionalStat(path.join(root,'.git','objects','info','alternates')))return {...summary,status:'external-objects'};
  const holder=await optionalStat(path.join(root,'.devlabs-labs'));
  if(holder&&!holder.isDirectory())return {...summary,status:'invalid-directory'};
  const known=new Set(labs.map(({id})=>id));
  const present=holder?await fs.readdir(path.join(root,'.devlabs-labs')):[];
  const registered=path.join(root,'.git','worktrees');
  const storage=await optionalStat(registered);
  if(!storage&&!present.length)return {...summary,status:'present'};
  if(!storage?.isDirectory())return {...summary,status:'metadata-missing'};
  const {branchPrefix}=practiceWorkspaceLayout(track);
  const worktrees=await Promise.all(present.filter(id=>known.has(id)).map(id=>inspectLab(root,track,id,branchPrefix)));
  const labsFound=worktrees.filter(Boolean);
  const described=new Set(labsFound.map(item=>item.metadata).filter(Boolean));
  const unused=(await fs.readdir(registered)).filter(name=>!described.has(name));
  return {...summary,status:unused.length?'unregistered-metadata':'present',labs:labsFound};
 }));
 return results.filter(Boolean);
}

export async function inspectOrderPracticeTree(directory){
 const scopes=['.'];
 for(const group of ['learners','guests']){
  const holder=path.join(directory,group);
  if(!(await optionalStat(holder))?.isDirectory())continue;
  for(const entry of await fs.readdir(holder,{withFileTypes:true})){
   if(entry.isDirectory())scopes.push(group+'/'+entry.name);
  }
 }
 const repositories=await Promise.all(scopes.map(async scope=>
  (await inspectOrderPracticeWorkspace(path.join(directory,scope))).map(repository=>({scope,...repository}))));
 return repositories.flat();
}

export function summarizeOrderPracticeTree(repositories){
 const details=repositories.map(({labs,...repository})=>({
  ...repository,labs:labs.map(({track,lab,status})=>({track,lab,status}))
 }));
 const labs=details.flatMap(item=>item.labs);
 return {
  repositories:details,attached:labs.filter(item=>item.status==='attached').length,
  needsRelocation:labs.filter(item=>item.status==='needs-relocation').length,
  blocking:details.filter(item=>item.status!=='present').length+
   labs.filter(item=>!['attached','needs-relocation'].includes(item.status)).length
 };
}
