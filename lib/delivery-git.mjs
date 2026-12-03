import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function withDeliveryTemp(work) {
  const directory=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-delivery-')));
  try {return await work(directory);}
  finally {await fs.rm(directory,{recursive:true,force:true});}
}

export function packageGit(command) {
  return async (cwd,args,{trim=true}={})=>{
    const result=await command('git',['-c','core.hooksPath=/dev/null','-c','protocol.allow=never',
      '-c','protocol.file.allow=always',...args],{cwd,timeout:15000,env:{
      GIT_CONFIG_SYSTEM:'/dev/null',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',
      GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'
    }});
    if (result.code!==0) throw new Error('Git 对象检查未完成（'+args[0]+'）。');
    return trim?result.output.trim():result.output;
  };
}
