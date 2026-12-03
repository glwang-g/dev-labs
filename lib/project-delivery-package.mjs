import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {inventoryRetestVersion} from './inventory-transfer.mjs';

const format='devlabs-project-delivery-1';
const refsByRole={delivery:'refs/heads/devlabs-delivery',original:'refs/heads/devlabs-original',
  parent:'refs/heads/devlabs-parent',source:'refs/heads/devlabs-source',baseline:'refs/heads/devlabs-baseline'};
const projects=new Set(['club','inventory','inventory-repair','inventory-retest','inventory-port']);
const oid=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const limit=24*1024*1024;
const checksum=bytes=>createHash('sha256').update(bytes).digest('hex');

async function temporary(work) {
  const directory=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-delivery-')));
  try {return await work(directory);}
  finally {await fs.rm(directory,{recursive:true,force:true});}
}

function packageGit(command) {
  return async (cwd,args)=>{
    const result=await command('git',['-c','core.hooksPath=/dev/null','-c','protocol.allow=never',
      '-c','protocol.file.allow=always',...args],{cwd,timeout:15000,env:{
      GIT_CONFIG_SYSTEM:'/dev/null',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',
      GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'
    }});
    if (result.code!==0) throw new Error('Git 对象检查未完成（'+args[0]+'）。');
    return result.output.trim();
  };
}

export async function buildDeliveryPackage(plan,{command,repository,clock=Date.now}) {
  if (!plan.ready) throw new Error('交付包所需的 Git 对象不完整，请先查看预检结果。');
  const git=packageGit(command);
  return temporary(async directory=>{
    const files=[],bundles=[];
    let remaining=limit;
    for (const project of new Set(plan.refs.map(ref=>ref.project))) {
      const source=await repository(project);
      if (!source) throw new Error('练习仓库已不可读取。');
      const refs=plan.refs.filter(ref=>ref.project===project).map(({role,commit})=>({role,commit}));
      const scratch=path.join(directory,project);
      const objectFormat=refs[0].commit.length===64?'sha256':'sha1';
      await git(directory,['init','-q','--bare','--object-format='+objectFormat,scratch]);
      await git(scratch,['fetch','-q','--no-tags','--no-write-fetch-head','--',source,
        ...refs.map(ref=>ref.commit+':'+refsByRole[ref.role])]);
      const name=project+'.bundle';
      const target=path.join(directory,name);
      await git(scratch,['bundle','create',target,...refs.map(ref=>refsByRole[ref.role])]);
      const {size}=await fs.stat(target);
      if (size>remaining) throw new Error('Git 交付包超出 24 MiB 上限。');
      remaining-=size;
      const bytes=await fs.readFile(target);
      files.push({name,project,refs,bytes:bytes.length,sha256:checksum(bytes)});
      bundles.push({name,base64:bytes.toString('base64')});
    }
    const packageData={format,createdAt:new Date(clock()).toISOString(),delivery:plan.delivery,files,bundles};
    await importDeliveryPackage(packageData,{command});
    return packageData;
  });
}

function packageFiles(packageData) {
  const {delivery,files,bundles}=packageData||{};
  if (packageData?.format!==format||!projects.has(delivery?.project)||!['delivery','revision'].includes(delivery.kind)||
      !Array.isArray(files)||files.length<1||files.length>2||!Array.isArray(bundles)||bundles.length!==files.length) {
    throw new Error('交付包格式无效。');
  }
  const roles=new Set(),names=new Set();
  let total=0;
  const output=files.map(file=>{
    if (!projects.has(file?.project)||file.name!==file.project+'.bundle'||names.has(file.name)||
        !Array.isArray(file.refs)||!file.refs.length||file.refs.length>4||
        !Number.isSafeInteger(file.bytes)||file.bytes<1||file.bytes>limit-total) throw new Error('交付包文件清单无效。');
    for (const ref of file.refs) {
      const {role,commit}=ref||{};
      if (!Object.hasOwn(refsByRole,role)||roles.has(role)||typeof commit!=='string'||!oid.test(commit)||
          commit.length!==file.refs[0]?.commit?.length||
          (role==='source'?file.project!=='inventory-retest'||delivery.project!=='inventory-port':file.project!==delivery.project)) {
        throw new Error('交付包引用清单无效。');
      }
      const recorded=delivery[{delivery:'commit',original:'original',parent:'parent',source:'sourceCommit',baseline:'baseline'}[role]];
      if (typeof recorded!=='string'||!commit.startsWith(recorded)||!/^[a-f0-9]{7,64}$/.test(recorded)) {
        throw new Error('Git 对象与交付记录不一致。');
      }
      roles.add(role);
    }
    const payload=bundles.find(bundle=>bundle?.name===file.name)?.base64;
    if (typeof payload!=='string'||payload.length!==Math.ceil(file.bytes/3)*4) throw new Error('交付包内容长度不符。');
    const bytes=Buffer.from(payload,'base64');
    if (bytes.length!==file.bytes||bytes.toString('base64')!==payload||checksum(bytes)!==file.sha256) {
      throw new Error('交付包文件 SHA-256 校验失败。');
    }
    total+=file.bytes;
    names.add(file.name);
    return {...file,content:bytes};
  });
  if (!roles.has('delivery')||Boolean(delivery.sourceCommit)!==roles.has('source')||
      Boolean(delivery.original)!==roles.has('original')||Boolean(delivery.parent)!==roles.has('parent')||
      Boolean(delivery.baseline)!==roles.has('baseline')) {
    throw new Error('交付包缺少已登记的 Git 对象。');
  }
  return output;
}

export async function importDeliveryPackage(packageData,{command,destination,review}={}) {
  const files=packageFiles(packageData);
  const git=packageGit(command);
  return temporary(async scratch=>{
    async function importInto(directory,checkout) {
      for (const file of files) {
        const bundled=path.join(scratch,file.name);
        await fs.writeFile(bundled,file.content);
        const repository=path.join(directory,file.project);
        const objectFormat=file.refs[0].commit.length===64?'sha256':'sha1';
        await git(directory,['init','-q','--object-format='+objectFormat,repository]);
        const expected=file.refs.map(ref=>ref.commit+' '+refsByRole[ref.role]).sort();
        const heads=(await git(repository,['bundle','list-heads',bundled])).split('\n').sort();
        if (heads.length!==expected.length||heads.some((head,index)=>head!==expected[index])) {
          throw new Error('Git bundle 中的引用与交付清单不一致。');
        }
        await git(repository,['bundle','verify',bundled]);
        await git(repository,['fetch','-q','--no-tags','--no-write-fetch-head','--',bundled,
          ...file.refs.map(ref=>refsByRole[ref.role]+':'+refsByRole[ref.role])]);
        for (const {role,commit} of file.refs) {
          if (await git(repository,['rev-parse','--verify',refsByRole[role]+'^{commit}'])!==commit) {
            throw new Error('Git bundle 中的提交与交付清单不一致。');
          }
        }
        await git(repository,['fsck','--full','--no-reflogs']);
        if (checkout) {
          const baseline=file.refs.find(ref=>ref.role==='baseline');
          if (file.project==='inventory-retest'&&baseline) {
            await git(repository,['update-ref','refs/tags/devlabs-'+inventoryRetestVersion,baseline.commit]);
          }
          const commit=(file.refs.find(ref=>['delivery','source'].includes(ref.role))||file.refs[0]).commit;
          await git(repository,['checkout','--detach','-q',commit]);
          if (await git(repository,['rev-parse','HEAD'])!==commit) throw new Error('恢复的 Git 提交与清单不一致。');
        }
      }
    }
    const verification=path.join(scratch,'verification');
    await fs.mkdir(verification);
    await importInto(verification,Boolean(review));
    const result={format,integrity:'verified',delivery:packageData.delivery,
      files:packageData.files.map(({name,project,refs,bytes,sha256})=>({name,project,refs,bytes,sha256}))};
    if (destination) {
      await fs.mkdir(destination,{mode:0o700});
      try {await importInto(destination,true);}
      catch(error) {await fs.rm(destination,{recursive:true,force:true});throw error;}
      result.restored=true;
    }
    if (review) result.review=await review(verification,result);
    return result;
  });
}

export async function loadDeliveryPackage(filename) {
  const file=await fs.open(filename,'r');
  try {
    const info=await file.stat();
    if (!info.isFile()||info.size>Math.ceil(limit/3)*4+1024*1024) throw new Error('交付包文件尺寸无效。');
    return JSON.parse(await file.readFile('utf8'));
  } finally {await file.close();}
}
