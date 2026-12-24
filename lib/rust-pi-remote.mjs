import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {rustPiLabs} from './curriculum.mjs';

const template = new URL('../templates/rust-pi/', import.meta.url);
const gatewayOrigin = 'https://codemuseum.freexlib.com';
const ongoing = new Set(['queued','compiling','running']);
const unavailable = output => ({outcome:'unavailable',output});

export const courseRuntimeLanguages={
  rust:{label:'Rust',filename:'main.rs',starter:'fn main() {\n    \n}'},
  java:{label:'Java',filename:'Museum.java',starter:'public class Museum {\n    public static void main(String[] args) {\n        \n    }\n}'},
  python:{label:'Python',filename:'main.py',starter:''},
  c:{label:'C',filename:'main.c',starter:'int main(void) {\n    return 0;\n}'},
  cpp:{label:'C++',filename:'main.cpp',starter:'int main() {\n    return 0;\n}'}
};

async function buildCheck(lab, source) {
  if (!rustPiLabs.some(item=>item.id===lab)) throw new Error('未知 Rust Lab。');
  const contract = await fs.readFile(new URL(lab+'/contract.rs',template),'utf8');
  const cases = [];
  const checks = contract
    .replaceAll(/\bpi_workshop::/g,'super::learner::')
    .replaceAll(/(?:env::var_os\("CARGO_MANIFEST_DIR"\)\.unwrap\(\)|env!\("CARGO_MANIFEST_DIR"\))/g,'"/work"')
    .replaceAll(/^#\[test\]\s*\nfn (\w+)\(/gm,(_,name)=>{
      cases.push(name);
      return 'pub(super) fn '+name+'(';
    });
  if (!cases.length || checks.includes('#[test]') || checks.includes('CARGO_MANIFEST_DIR')) {
    throw new Error('远端验收用例配置有误。');
  }
  const marker = 'devlabs-check-'+randomUUID();
  const runCases = cases.map(name=>`run(${JSON.stringify(name)}, contract::${name});`).join('\n');
  return {marker,count:cases.length,code:`mod learner {
${source}
}
mod contract {
${checks}
}
fn main() {
    let mut passed = 0;
    let mut run = |name, check: fn()| {
        if std::panic::catch_unwind(check).is_ok() {
            println!("通过 · {}", name);
            passed += 1;
        } else {
            println!("未通过 · {}", name);
        }
    };
    ${runCases}
    println!("test result: {}. {} passed; {} failed;", if passed == ${cases.length} { "ok" } else { "FAILED" }, passed, ${cases.length} - passed);
    if passed != ${cases.length} { std::process::exit(1); }
    println!("${marker}");
}
`};
}

export function remoteRustVerifier(origin) {
  if (origin!==gatewayOrigin) throw new Error('远端 Rust 验收地址无效。');
  let cookie = '', busy = false;
  async function request(path, options = {}) {
    const headers = {origin};
    if (cookie) headers.cookie = cookie;
    if (options.body) headers['content-type'] = 'application/json';
    const response = await fetch(origin+path,{...options,headers,redirect:'error',signal:AbortSignal.timeout(4500)});
    const session = response.headers.getSetCookie().find(value=>value.startsWith('__Host-museum-execution='));
    if (session) cookie = session.split(';',1)[0];
    return response;
  }
  async function execute(payload,deadline) {
    let jobPath;
    try {
      const submitted = await request('/api/executions',{method:'POST',body:JSON.stringify(payload)});
      if (submitted.status===429) throw new Error('远端 Rust 验收繁忙，请稍后重试。');
      if (!submitted.ok) throw new Error('远端 Rust 验收暂不可用，请稍后重试。');
      let result = await submitted.json();
      if (!/^[a-f0-9]{32}$/.test(result.id)) throw new Error('远端返回了无效的验收标识。');
      jobPath = '/api/executions/'+result.id;
      while (ongoing.has(result.state)&&Date.now()<deadline) {
        await delay(350);
        const response = await request(jobPath);
        if (!response.ok) throw new Error('暂时无法读取远端验收结果。');
        result = await response.json();
      }
      if (ongoing.has(result.state)){
        await request(jobPath,{method:'DELETE'}).catch(()=>{});
        return {state:'timed_out',stderr:'远端验收等待超时，请稍后重试。'};
      }
      return result;
    } catch (error) {
      if(jobPath)await request(jobPath,{method:'DELETE'}).catch(()=>{});
      throw error;
    }
  }

  const verify = async (lab,source) => {
    if (busy) return unavailable('远端 Rust 验收正在运行，请稍后重试。');
    busy = true;
    try {
      const {code,marker,count} = await buildCheck(lab,source);
      const result = await execute({language:'rust',code},Date.now()+25000);
      const stdout = typeof result.stdout==='string'?result.stdout:'';
      const compilerOutput = typeof result.compilerStderr==='string'?result.compilerStderr.trim().slice(-12000):'';
      const output = [stdout,result.stderr].filter(value=>typeof value==='string'&&value)
        .join('\n').replaceAll(marker,'').trim().slice(-12000);
      if (result.state==='completed'&&result.exitCode===0&&stdout.split(/\r?\n/).includes(marker)&&
          stdout.includes(`test result: ok. ${count} passed; 0 failed;`)) {
        return {outcome:'passed',output,compilerOutput};
      }
      if (['completed','failed','compile_error'].includes(result.state)) {
        return {outcome:'failed',output:output||(compilerOutput?'':'程序没有完成本题的验收检查。'),compilerOutput};
      }
      return {outcome:'interrupted',output:output||'远端验收未能运行完毕，请稍后重试。',compilerOutput};
    } catch {
      return unavailable('暂时无法连接远端 Rust 验收，请稍后重试。');
    } finally { busy = false; }
  };
  verify.files = (code,cases) => verifyProgram('rust',code,cases,true);
  verify.program = (language,code,cases) => verifyProgram(language,code,cases,false);
  async function verifyProgram(language,code,cases,files) {
    if(!Object.hasOwn(courseRuntimeLanguages,language))throw new Error('暂不支持该运行语言。');
    if(busy)throw Object.assign(new Error('远端 Rust 验收正在运行，请稍后重试。'),{status:503});
    busy=true;
    const deadline=Date.now()+13000;
    try {
      const rows=[];
      for(const {name,input,expected} of cases){
        if(Date.now()>=deadline)throw new Error('远端 Rust 文件验收等待超时，请稍后重试。');
        const result=await execute({language,code,...(files?{rustFileInput:input}:{stdin:input})},deadline);
        if(result.state==='compile_error'){
          rows.push({name,passed:false,reason:'编译失败',diagnostic:result.compilerStderr?.slice(0,2000)});
          continue;
        }
        if(['failed','timed_out','compile_timed_out','output_limit'].includes(result.state)){
          rows.push({name,passed:false,reason:'运行失败或超时'});
          continue;
        }
        if(result.state!=='completed'||result.exitCode!==0||(files&&!['ok','missing','invalid'].includes(result.rustFileStatus)))
          throw new Error('远端 Rust 文件验收尚不可用，请稍后重试。');
        if(files&&result.rustFileStatus!=='ok'){
          rows.push({name,passed:false,reason:result.rustFileStatus==='missing'?'目标文件未生成':'目标文件格式或大小不符合要求'});
          continue;
        }
        const output=files?result.rustFileOutput:result.stdout;
        if(typeof output!=='string')throw new Error('远端未返回程序输出。');
        const normalize=value=>value.replace(/\r\n/g,'\n');
        const passed=expected===undefined||normalize(output)===normalize(expected);
        const reason=expected===undefined?'运行完成':passed?(files?'文件内容匹配':'标准输出匹配'):
          files?'文件内容不匹配':'标准输出不匹配';
        rows.push({name,passed,reason,actual:output.slice(0,2000)});

      }
      return rows;
    } catch(error) {
      throw Object.assign(new Error(error.message),{status:503});
    } finally {busy=false;}
  };
  return verify;
}
