import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomInt,randomUUID} from 'node:crypto';
import {inventoryTransfer,inventoryRepair} from './curriculum.mjs';
import {inventoryPracticeAvailable} from './guided-practice.mjs';

const transferFiles=['store.cjs','service.cjs','check.cjs','README.md'];
const revision=code=>createHash('sha256').update(code).digest('hex');
export const inventoryRetestVersion='inventory-retry-v1';
export const inventoryRetestLabels={
  baseline:'学员反例在基线复现缺陷',submission:'学员反例在交付提交通过',
  retry:'缺货后的重试契约',regression:'原 HTTP 回归'
};

export function createInventoryTransfer({directory,template,command,repair=false}) {
  const source=path.join(directory,'store.cjs');
  const regressionFile=path.join(directory,'repair-regression.json');
  const files=repair?[...transferFiles,'repair-check.cjs']:transferFiles;
  const templateFile=file=>path.join(template,repair&&file==='store.cjs'?'store-broken.cjs':
    repair&&file==='README.md'?'README-repair.md':file);
  const fingerprint=(code,regression)=>repair?revision(JSON.stringify([code,regression])):revision(code);
  async function git(...args) {
    const result=await command('git',['-c','core.hooksPath=/dev/null',...args],{cwd:directory});
    if (result.code!==0) throw new Error(result.output.trim()||'库存练习的 Git 操作失败。');
    return result.output.trim();
  }
  async function prepare() {
    await fs.mkdir(directory,{recursive:true});
    if (await fs.realpath(directory)!==directory) throw new Error('库存项目需要独立的本机目录。');
    try {
      const metadata=await fs.lstat(path.join(directory,'.git'));
      if (!metadata.isDirectory()) throw new Error('库存项目需要独立的 Git 仓库。');
    } catch (error) {
      if (error.code!=='ENOENT') throw error;
      await git('init','-q');
      await git('config','user.name','DevLabs Learner');
      await git('config','user.email','learner@devlabs.local');
    }
    if (await git('rev-parse','--show-toplevel')!==directory) throw new Error('库存项目不能使用外部的 Git 仓库。');
    for (const file of files) {
      try { await fs.copyFile(templateFile(file),path.join(directory,file),fs.constants.COPYFILE_EXCL); }
      catch(error) { if(error.code!=='EEXIST')throw error; }
    }
    if (!(await git('rev-list','--all'))) {
      await git('add','--',...files);
      await git('commit','-qm','chore: start inventory transfer','--only','--',...files);
    }
  }
  async function run(script,...extra) {
    return command(process.execPath,['--permission','--allow-fs-read='+template,'--allow-fs-read='+directory,
      '--allow-net','--max-old-space-size=96',path.join(template,script),source,...extra,String(randomInt(100,900))],
    {cwd:directory,timeout:8000});
  }
  return async function transfer(state,body) {
    if (repair&&!state.inventoryProject?.commit) throw new Error('先交付库存迁移任务，再进入故障排查。');
    if (!repair&&state.clubProject?.step!==3) throw new Error('先完成社团项目交付，再开始独立迁移任务。');
    if (!['open','save','check','deliver'].includes(body.action)) throw new Error('未知的库存练习操作。');
    await prepare();
    if (!(await fs.lstat(source)).isFile()) throw new Error('store.cjs 必须是库存练习目录内的文件。');
    let code=await fs.readFile(source,'utf8');
    const key=repair?'inventoryRepair':'inventoryProject';
    const progress=state[key]||={attempts:[]};
    let regression=progress.regression;
    if (repair&&body.regression!==undefined) {
      const {stock,quantity,expected}=body.regression??{};
      if (![stock,quantity,expected].every(Number.isSafeInteger)||quantity<=0||stock>100000||quantity>stock||expected!==stock) {
        throw new Error('请填写有效的初始库存、正整数预留数量和重复撤销后的正确库存。');
      }
      regression={stock,quantity,expected};
    }
    if (repair&&body.action==='deliver'&&!regression) throw new Error('请先填写并运行一条自己的重复撤销用例。');
    const changedCode=body.action!=='open'&&body.code!==undefined&&body.code!==code;
    const changedRegression=JSON.stringify(regression)!==JSON.stringify(progress.regression);
    if ((changedCode||changedRegression)&&body.revision!==fingerprint(code,progress.regression)) {
      throw new Error('库存草稿已在别处修改，请刷新后比较两份草稿。');
    }
    if (changedCode) {
      if (typeof body.code!=='string'||!body.code.trim()||body.code.length>16000) throw new Error('请提交 1 至 16000 字符的代码。');
      await fs.writeFile(source,body.code);
      code=body.code;
    }
    const current=fingerprint(code,regression);
    if (regression) progress.regression=regression;
    if (['check','deliver'].includes(body.action)) {
      for (const file of files.filter(name=>name!=='store.cjs')) {
        const target=path.join(directory,file);
        if (!(await fs.lstat(target)).isFile() ||
          !(await fs.readFile(target)).equals(await fs.readFile(templateFile(file)))) {
          throw new Error('请恢复库存练习提供的 '+file+'。');
        }
      }
      let custom;
      if (repair&&progress.regression) {
        const temporary=regressionFile+'.'+randomUUID()+'.tmp';
        try {
          await fs.writeFile(temporary,JSON.stringify(progress.regression)+'\n',{flag:'wx'});
          await fs.rename(temporary,regressionFile);
        } finally { await fs.rm(temporary,{force:true}); }
        custom=await run('repair-check.cjs',regressionFile);
      }
      const checked=custom?.code!==undefined&&custom.code!==0?custom:await run('check.cjs');
      if (fingerprint(await fs.readFile(source,'utf8'),regression)!==current||
          (custom&&(await fs.readFile(regressionFile,'utf8')).trim()!==JSON.stringify(regression))) {
        throw new Error('检查时文件发生变化，请重试。');
      }
      const attempt={at:new Date().toISOString(),revision:current,passed:checked.code===0,
        detail:checked.code===0?'HTTP 回归通过。':repair?(checked.output.trim().split('\n').slice(0,5).join('\n')||'检查未完成。'):
          'HTTP 回归未全部通过，请核对任务契约。'};
      progress.attempts.push(attempt);
      if (body.action==='deliver'&&attempt.passed) {
        for (const file of files.slice(1)) {
          if (await git('show','HEAD:'+file)!==(await fs.readFile(templateFile(file),'utf8')).trim()) {
            throw new Error('当前 Git 提交中的 '+file+' 与练习版本不同。请先恢复 Git 中的模板文件。');
          }
        }
        const prior=await git('show','HEAD:store.cjs');
        const changed=repair?['store.cjs','repair-regression.json']:['store.cjs'];
        if (repair) await git('add','--','repair-regression.json');
        const diff=await git('diff','HEAD','--',...changed);
        if (prior!==code.trim()||diff) await git('commit','-qm',repair?'fix: verify duplicate release':'feat: verify inventory reservations','--only','--',...changed);
        const committed=await git('show','HEAD:store.cjs');
        if (committed!==code.trim()) throw new Error('提交与验收的库存代码不同，请重试。');
        if (repair&&await git('show','HEAD:repair-regression.json')!==JSON.stringify(regression)) {
          throw new Error('提交与验收的回归用例不同，请重试。');
        }
        progress.commit=await git('rev-parse','--short','HEAD');
        progress.firstDeliveredAt ||= progress.deliveredAt || attempt.at;
        progress.deliveredAt=attempt.at;
      }
    }
    return {...(repair?inventoryRepair:inventoryTransfer),repair,practiceAvailable:!repair&&inventoryPracticeAvailable(state),
      regression:progress.regression,directory,code,revision:current,latest:progress.attempts.findLast(a=>a.revision===current),
      checks:progress.attempts.length,commit:progress.commit,deliveredAt:progress.deliveredAt};
  };
}
