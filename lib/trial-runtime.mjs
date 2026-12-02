import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {isIPv4} from 'node:net';

export const trialImage='node:25.8.0-bookworm-slim';
export const trialApis=new Set(['/api/session','/api/relationships','/api/guest-preview','/api/state','/api/export',
  '/api/device-check','/api/followups',
  '/api/quick-start',
  '/api/guided-practice',
  '/api/club-project','/api/club-pilot','/api/club-pilot-sessions','/api/club-feedback','/api/teaching']);

export function trialOrigin(value) {
  const url=new URL(value);
  const [a,b]=url.hostname.split('.').map(Number);
  const privateAddress=isIPv4(url.hostname)&&(a===10||a===127||(a===192&&b===168)||(a===172&&b>=16&&b<=31));
  if (!privateAddress||url.protocol!=='https:'||url.pathname!=='/'||url.username||url.password||url.search||url.hash) {
    throw new Error('试教地址必须是 HTTPS 私有 IPv4 地址。');
  }
  return url;
}

export async function verifyTrialImage(command) {
  const checked=await command('docker',['image','inspect','--format','{{.Id}}',trialImage]);
  const id=checked.output.trim();
  if (checked.code!==0||!/^sha256:[0-9a-f]{64}$/.test(id)) {
    throw new Error('无法读取试教容器镜像。请启动 Docker 并预先拉取 '+trialImage+'。');
  }
  return id;
}

export function trialDockerCommand(command) {
  const env=Object.fromEntries(['DOCKER_HOST','DOCKER_CONTEXT'].filter(key=>process.env[key]).map(key=>[key,process.env[key]]));
  const config=process.env.DOCKER_CONFIG||path.join(os.homedir(),'.docker');
  return (bin,args,options)=>command(bin,['--config',config,...args],{...options,env});
}

export function createTrialRunner({root,command,image}) {
  let active=0;
  return async function run(args,{cwd,input,timeout=7000}={}) {
    const harness=args.some(arg=>arg.endsWith('/lib/code-runner.mjs'));
    const exercise=!harness&&args.at(-1)==='check.cjs'&&cwd;
    if (!harness&&!exercise) throw new Error('多设备试教只允许运行社团项目的验收程序。');
    if (active>=3) return {code:null,output:'试教运行器正忙，请稍后重试。'};
    const name='devlabs-trial-'+randomUUID();
    const mount=harness?path.join(root,'lib'):cwd;
    const target=harness?'/engine':'/exercise';
    if (mount.includes(',')) throw new Error('试教挂载目录不能含逗号。');
    const sandboxArgs=harness?args.map(arg=>arg.replaceAll(path.join(root,'lib'),'/engine')):
      ['--permission','--allow-fs-read=/exercise','--max-old-space-size=64','check.cjs'];
    active++;
    try {
      return await command('docker',['run','--rm','--interactive','--name',name,'--network','none',
        '--read-only','--tmpfs','/tmp:size=16m,noexec,nosuid,nodev','--cap-drop','ALL',
        '--security-opt','no-new-privileges=true','--pids-limit','64','--memory','192m','--memory-swap','192m',
        '--cpus','1','--user','1000:1000','--log-driver','none',
        '--mount','type=bind,source='+mount+',target='+target+',readonly','--workdir',target,
        image,'node',...sandboxArgs],{input,timeout:timeout+5000});
    } finally {
      active--;
      await command('docker',['rm','-f',name],{timeout:4000});
    }
  };
}
