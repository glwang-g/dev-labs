import path from 'node:path';

const name=/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;

function line(input){
 if(typeof input!=='string')return null;
 const value=input.replace(/\r?\n$/,'');
 return value&&!/[\x00\r\n]/.test(value)?value:null;
}

function location(root,lab,value){
 const expected=path.join(root,'.devlabs-labs',lab);
 const absolute=path.resolve(expected,value);
 const metadata=path.basename(absolute);
 const common=path.dirname(path.dirname(absolute));
 if(!name.test(metadata)||path.basename(path.dirname(absolute))!=='worktrees'||path.basename(common)!=='.git'){
  return null;
 }
 return {metadata,common,repository:path.dirname(common)};
}

export function practiceWorktreeMetadataName(root,lab,forward){
 if(!path.isAbsolute(root)||typeof lab!=='string'||!name.test(lab))return null;
 const marker=line(forward);
 if(!marker?.startsWith('gitdir: ')||marker.length<=8)return null;
 return location(root,lab,marker.slice(8))?.metadata??null;
}

export function inspectPracticeWorktreePointers({root,lab,forward,backward,shared}){
 if(!path.isAbsolute(root)||typeof lab!=='string'||!name.test(lab)){
  throw new Error('工作树位置或 Lab 标识无效。');
 }
 const marker=line(forward);
 const back=line(backward);
 const common=line(shared);
 if(!marker?.startsWith('gitdir: ')||!back||!common)return {status:'invalid-pointer'};
 const value=marker.slice('gitdir: '.length);
 const inferred=location(root,lab,value);
 if(!inferred||!value)return {status:'invalid-pointer'};
 const {metadata,repository}=inferred;
 const oldAdmin=path.join(inferred.common,'worktrees',metadata);
 if(path.resolve(oldAdmin,back)!==path.join(repository,'.devlabs-labs',lab,'.git')||
    path.resolve(oldAdmin,common)!==inferred.common){
  return {status:'inconsistent-pointer'};
 }
 const targetAdmin=path.join(root,'.git','worktrees',metadata);
 const normalized={
  forward:'gitdir: '+targetAdmin+'\n',
  backward:path.join(root,'.devlabs-labs',lab,'.git')+'\n',
  shared:'../..\n'
 };
 return {status:repository===root?'attached':'needs-relocation',metadata,normalized};
}
