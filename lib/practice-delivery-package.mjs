import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {packageGit,withDeliveryTemp} from './delivery-git.mjs';
import {runLocalCommand} from './local-command.mjs';
import {createPracticeDeliveryManifest,practiceBundleLimit,validatePracticeDeliveryManifest} from './practice-delivery-manifest.mjs';

const refs={baseline:'refs/heads/devlabs-package-baseline',delivery:'refs/heads/devlabs-package-delivery'};
const objectFormat=commit=>commit.length===64?'sha256':'sha1';

async function ensureSize(file){
 const {size}=await fs.stat(file);
 if(size>practiceBundleLimit)throw new Error('Git bundle 超出 24 MiB 上限。');
}

export async function buildPracticeDeliveryPackage({delivery,integrity,directory,layout,checks}){
 if(integrity.status!=='verified')throw new Error('请先验证准备打包的交付。');
 const git=packageGit(runLocalCommand);
 return withDeliveryTemp(async scratch=>{
  const source=await fs.realpath(directory);
  const repository=path.join(scratch,'export');
  await git(scratch,['init','-q','--bare','--object-format='+objectFormat(delivery.commit),repository]);
  await git(repository,['fetch','-q','--no-tags','--no-write-fetch-head','--',source,
   integrity.baseline+':'+refs.baseline,delivery.commit+':'+refs.delivery]);
  const bundle=path.join(scratch,'practice.bundle');
  await git(repository,['bundle','create',bundle,refs.baseline,refs.delivery]);
  await ensureSize(bundle);
  const manifest=createPracticeDeliveryManifest(delivery,integrity,await fs.readFile(bundle),{checks});
  await importPracticeDeliveryPackage(manifest,layout);
  return manifest;
 });
}

async function inspectPracticeObjects(git,repository,bundle,manifest,layout){
 const {delivery,git:metadata}=manifest;
 const expected=[metadata.baseline+' '+refs.baseline,delivery.commit+' '+refs.delivery].sort().join('\n');
 const actual=(await git(repository,['bundle','list-heads',bundle])).split('\n').sort().join('\n');
 if(actual!==expected)throw new Error('Git bundle 引用与交付清单不一致。');
 await git(repository,['bundle','verify',bundle]);
 await git(repository,['fetch','-q','--no-tags','--no-write-fetch-head','--',bundle,
  refs.baseline+':'+refs.baseline,refs.delivery+':'+refs.delivery]);
 await git(repository,['fsck','--strict','--full','--no-reflogs']);
 if(await git(repository,['rev-parse','--verify',refs.delivery+'^{commit}'])!==delivery.commit||
    await git(repository,['rev-parse','--verify',refs.baseline+'^{commit}'])!==metadata.baseline||
    await git(repository,['rev-list','--max-parents=0',delivery.commit])!==metadata.baseline||
    await git(repository,['show','-s','--format=%s',metadata.baseline])!==layout.initialMessage){
  throw new Error('Git 提交或练习基线不一致。');
 }
 if(await git(repository,['diff','--no-ext-diff','--no-textconv','--name-only',metadata.baseline,delivery.commit,'--'])!==layout.editable){
  throw new Error('交付修改了受检文件之外的内容。');
 }
 for(const commit of [metadata.baseline,delivery.commit]){
  const tree=await git(repository,['ls-tree','-r','-z',commit]);
  const files=tree.split('\0').filter(Boolean).map(row=>{
   const match=/^100(?:644|755) blob [a-f0-9]+\t([a-zA-Z0-9._-]+)$/.exec(row);
   if(!match)throw new Error('Git 交付含有不支持的文件类型。');
   return match[1];
  });
  if(files.sort().join('\n')!==[...layout.files].sort().join('\n'))throw new Error('Git 文件清单与练习不一致。');
 }
 const object=delivery.commit+':'+metadata.editable;
 const size=Number(await git(repository,['cat-file','-s',object]));
 if(size>16000)throw new Error('受检文件超出练习上限。');
 const source=await git(repository,['cat-file','blob',object],{trim:false});
 if(Buffer.byteLength(source)!==size||createHash('sha256').update(source).digest('hex')!==delivery.assessment.revision){
  throw new Error('Git 受检文件与验收摘要不一致。');
 }
}

async function restorePracticeObjects(git,repository,manifest,layout,destination){
 const {delivery,git:metadata}=manifest;
 await git(repository,['checkout','-q','-b','devlabs-restored-baseline',metadata.baseline]);
 await git(repository,['branch',layout.finalBranch,delivery.commit]);
 const evidence=path.join(repository,'.git',layout.evidenceName);
 const assessmentId=delivery.assessment.id;
 const deliveryId='delivery-'+delivery.commit;
 const assessment={...delivery.assessment,lab:delivery.lab,mode:'assessment',commit:delivery.commit,
  committed:true,passed:true,importedFrom:manifest.format};
 const record={id:deliveryId,mode:'delivery',at:delivery.at,commit:delivery.commit,assessment:assessmentId};
 await fs.mkdir(evidence,{mode:0o700});
 await fs.mkdir(path.join(repository,'data'));
 await fs.writeFile(path.join(evidence,assessmentId+'.json'),JSON.stringify(assessment)+'\n',{flag:'wx',mode:0o600});
 await fs.writeFile(path.join(evidence,deliveryId+'.json'),JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
 await fs.mkdir(destination,{mode:0o700});
 try{
  for(const name of await fs.readdir(repository)){
   await fs.cp(path.join(repository,name),path.join(destination,name),{
    recursive:true,force:false,errorOnExist:true
   });
  }
 }catch(error){
  await fs.rm(destination,{recursive:true,force:true});
  throw error;
 }
}

export async function importPracticeDeliveryPackage(manifest,layout,{destination}={}){
 const bytes=validatePracticeDeliveryManifest(manifest);
 if(!layout||manifest.git.editable!==layout.editable)throw new Error('受检文件与练习类型不一致。');
 const git=packageGit(runLocalCommand);
 return withDeliveryTemp(async scratch=>{
  const repository=path.join(scratch,'repo');
  const bundle=path.join(scratch,manifest.bundle.name);
  await fs.writeFile(bundle,bytes,{flag:'wx',mode:0o600});
  await git(scratch,['init','-q','--object-format='+objectFormat(manifest.delivery.commit),repository]);
  await inspectPracticeObjects(git,repository,bundle,manifest,layout);
  if(destination)await restorePracticeObjects(git,repository,manifest,layout,destination);
  const {base64,...file}=manifest.bundle;
  return {format:manifest.format,integrity:'verified',delivery:manifest.delivery,git:manifest.git,
   bundle:file,...(destination?{restored:true}:{})};
 });
}

export async function loadPracticeDeliveryPackage(filename){
 const file=await fs.open(filename,'r');
 try{
  const info=await file.stat();
  if(!info.isFile()||info.size>Math.ceil(practiceBundleLimit/3)*4+1024*1024)throw new Error('交付包文件尺寸无效。');
  return JSON.parse(await file.readFile('utf8'));
 }finally{await file.close();}
}
