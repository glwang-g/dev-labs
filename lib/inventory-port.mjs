import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {isDeepStrictEqual} from 'node:util';
import {inventoryPort} from './curriculum.mjs';
import {portAssessment,portSamples,portTraining} from './inventory-port-cases.mjs';
import {inspectPython} from './runtime-preflight.mjs';
import {firstPortMismatch,locatePythonError,portLogs,publicPortRuns,readPortTrace,savePortCase} from './inventory-port-debug.mjs';
import {handlePortCoverage,portCoverageView,runPortCoverage} from './inventory-port-coverage.mjs';
import {handlePortChallenge,portChallengeAttempts,portChallengeView} from './inventory-port-challenge.mjs';

const editable=inventoryPort.files;
const support=['service.py','README.md'];
const hash=draft=>createHash('sha256').update(JSON.stringify(editable.map(file=>draft[file]))).digest('hex');
const sha=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const receiptActions=new Set(['sample','check','deliver','case-run','case-rerun','coverage-run']);
const publicTraining=({title,initial,steps,predictionStep,options})=>({
  title,initial,steps:steps.map(({expected,...request})=>request),predictionStep,options
});

export function inventoryPortStatus(state) {
  const task=state?.inventoryPort;
  if (!task&&!state?.inventoryRetest?.commit) return null;
  return task?{status:task.commit?'completed':'started',sourceCommit:task.sourceCommit,commit:task.commit||null,
    completedAt:task.completedAt||null}: {status:'available'};
}

export function inventoryPortEvidence(state) {
  const task=state?.inventoryPort;
  if (!task) return null;
  return {...inventoryPortStatus(state),attempts:task.attempts||[],training:task.training||[],
    coveragePractice:task.coveragePractice||[],coverageChallenge:portChallengeAttempts(task)};
}

export function createInventoryPort({directory,sourceDirectory,template,inventoryTemplate,command,clock=Date.now}) {
  const rootGit=(cwd,...args)=>command('git',['-c','core.hooksPath=/dev/null',...args],{cwd});
  const git=(...args)=>rootGit(directory,...args);
  const today=()=>new Date(clock()).toISOString();
  async function fileOrMissing(file) {
    let info;
    try { info=await fs.lstat(file); }
    catch(error) { if (error.code==='ENOENT') return null; throw error; }
    if (!info.isFile()) throw new Error('练习文件必须是仓库里的普通文件。');
    return fs.readFile(file,'utf8');
  }
  async function confirmRepository(cwd) {
    const root=await fs.lstat(cwd);
    const metadata=await fs.lstat(path.join(cwd,'.git'));
    if (!root.isDirectory()||!metadata.isDirectory()||await fs.realpath(cwd)!==cwd) throw new Error('需要独立的本机 Git 仓库。');
    const result=await rootGit(cwd,'rev-parse','--show-toplevel');
    if (result.code!==0||result.output.trim()!==cwd) throw new Error('无法定位练习仓库。');
  }
  async function starter() {
    return Object.fromEntries(await Promise.all(editable.map(async file=>[file,await fs.readFile(path.join(template,file),'utf8')])));
  }
  async function source(commit) {
    if (!sha.test(commit)) throw new Error('缺少可读取的 JavaScript 交付提交。');
    await confirmRepository(sourceDirectory);
    const file=await rootGit(sourceDirectory,'show',commit+':store.cjs');
    if (file.code!==0) throw new Error('无法读取作为对照的 JavaScript 交付。');
    return file.output;
  }
  async function prepare(sourceCommit) {
    await source(sourceCommit);
    const base=await starter();
    try { await fs.mkdir(directory); }
    catch(error) { if (error.code!=='EEXIST') throw error; }
    if (!(await fs.lstat(directory)).isDirectory()||await fs.realpath(directory)!==directory) {
      throw new Error('Python 迁移需要单独的本机目录。');
    }
    const existing=await fs.lstat(path.join(directory,'.git')).catch(error=>{if(error.code!=='ENOENT')throw error;});
    if (!existing) {
      const init=await git('init','-q','-b','main');
      if (init.code!==0) throw new Error('无法初始化 Python 迁移仓库。');
    }
    await confirmRepository(directory);
    const previous=await git('rev-parse','--verify','HEAD');
    if (previous.code!==0) {
      for (const file of [...editable,...support]) {
        const target=path.join(directory,file);
        const expected=base[file]??await fs.readFile(path.join(template,file),'utf8');
        const current=await fileOrMissing(target);
        if (current===null) await fs.writeFile(target,expected,{flag:'wx'});
        else if (current!==expected) throw new Error('已有练习文件与任务初始版本不符。');
      }
      const staged=await git('add','--',...editable,...support);
      if (staged.code!==0||(await commit('chore: start Python inventory port',[...editable,...support])).code!==0) {
        throw new Error('无法记录 Python 迁移的初始提交。');
      }
    }
    const head=await git('rev-parse','--verify','HEAD');
    if (head.code!==0||!sha.test(head.output.trim())) throw new Error('无法读取初始提交。');
    for (const file of [...editable,...support]) {
      const stored=await git('show',head.output.trim()+':'+file);
      if (stored.code!==0||stored.output!==(base[file]??await fs.readFile(path.join(template,file),'utf8'))) {
        throw new Error('Git 仓库包含与初始任务不同的文件。');
      }
    }
    return {version:'inventory-port-1',baseline:head.output.trim(),sourceCommit,draft:base,attempts:[],training:[]};
  }
  const commit=(message,files)=>git('-c','user.name=DevLabs Learner','-c','user.email=learner@devlabs.local',
    '-c','commit.gpgsign=false','commit','-qm',message,'--only','--',...files);

  const traceInput=cases=>JSON.stringify(cases.map(({initial,steps})=>({
    initial,steps:steps.map(({method,path,body})=>({method,path,body}))
  })));
  const nodeTraceArgs=['--permission','--allow-net','--allow-fs-read='+template,'--allow-fs-read='+inventoryTemplate];
  const nodeTrace=path.join(template,'trace.cjs');
  async function coverageTrace(task,scenario,fault,model=false) {
    const temporary=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-coverage-')));
    try {
      const store=path.join(temporary,'store.cjs');
      if (!fault&&!model) await fs.writeFile(store,await source(task.sourceCommit));
      const runner=fault?['--fault-model',fault]:[model?'--fault-model':store];
      const options={cwd:temporary,input:traceInput([scenario]),timeout:6500,captureChannels:true};
      const result=await command(process.execPath,[...nodeTraceArgs,'--allow-fs-read='+temporary,nodeTrace,...runner],options);
      const {rows,diagnostic}=readPortTrace(result,[scenario]);
      return {rows:diagnostic?null:rows[0]};
    } finally {await fs.rm(temporary,{recursive:true,force:true});}
  }

  async function traces(task,draft,cases,{training=false,publicRun=false}={}) {
    const sourceText=await source(task.sourceCommit);
    const runtime=training?null:await inspectPython(command);
    const temporary=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-inventory-port-')));
    try {
      const store=path.join(temporary,'store.cjs');
      await fs.writeFile(store,sourceText);
      for (const file of editable) await fs.writeFile(path.join(temporary,file),draft[file]);
      await fs.copyFile(path.join(template,'service.py'),path.join(temporary,'service.py'));
      const input=traceInput(cases);
      const options={cwd:temporary,input,timeout:6500,captureChannels:true};
      async function timed(bin,args) {
        const start=performance.now();
        return {...await command(bin,args,options),elapsedMs:Math.round(performance.now()-start)};
      }
      const [js,python]=await Promise.all([
        timed(process.execPath,[...nodeTraceArgs,'--allow-fs-read='+temporary,nodeTrace,store]),
        runtime?.status==='ready'?timed('python3',['-I','-B','-u',path.join(template,'trace.py'),temporary]):null
      ]);
      const jsTrace=readPortTrace(js,cases);
      const pythonTrace=python?readPortTrace(python,cases):{rows:null,diagnostic:runtime?.status==='unsupported'?
        'runtime-unsupported':runtime?'runtime-unavailable':null};
      const publicEvidence=publicRun?{
        js:jsTrace.rows?.[0]?.length?jsTrace.rows[0]:null,
        python:pythonTrace.rows?.[0]?.length?pythonTrace.rows[0]:null,
        logs:{js:portLogs(js,jsTrace.diagnostic,temporary),python:portLogs(python,pythonTrace.diagnostic,temporary)},
        execution:{js:{version:process.version,elapsedMs:js.elapsedMs},
          python:{version:runtime.version,elapsedMs:python?.elapsedMs??null}},
        location:pythonTrace.diagnostic==='process-error'?locatePythonError(python.stderr??python.output,temporary,editable):null,
        mismatch:{js:firstPortMismatch(cases[0],jsTrace.rows?.[0]),python:firstPortMismatch(cases[0],pythonTrace.rows?.[0])}
      }:undefined;
      return {js:jsTrace.diagnostic?null:jsTrace.rows,python:pythonTrace.diagnostic?null:pythonTrace.rows,runtime,
        publicEvidence,diagnostics:{js:jsTrace.diagnostic,python:pythonTrace.diagnostic}};
    } finally { await fs.rm(temporary,{recursive:true,force:true}); }
  }

  async function ship(task,draft) {
    await confirmRepository(directory);
    const head=await git('rev-parse','HEAD');
    if (head.code!==0) throw new Error('无法读取迁移仓库的当前提交。');
    if (head.output.trim()===task.baseline) {
      const base=await starter();
      for (const file of editable) {
        const current=await fileOrMissing(path.join(directory,file));
        if (current!==base[file]&&current!==draft[file]) throw new Error('磁盘草稿已被其他编辑器修改，已保留磁盘内容。');
      }
      for (const file of editable) await fs.writeFile(path.join(directory,file),draft[file]);
      const staged=await git('add','--',...editable);
      if (staged.code!==0||(await commit('feat: complete Python inventory port',editable)).code!==0) {
        throw new Error('无法创建迁移提交。');
      }
    }
    const final=await git('rev-parse','HEAD');
    const selected=final.output.trim();
    if (final.code!==0||!sha.test(selected)) throw new Error('无法读取迁移提交标识。');
    const parents=await git('rev-list','--parents','-n','1',selected);
    const paths=await git('diff-tree','--no-commit-id','--name-only','-r',selected);
    if (parents.output.trim()!==selected+' '+task.baseline||paths.code!==0||!paths.output.trim()||
        paths.output.trim().split('\n').some(file=>!editable.includes(file))) throw new Error('仓库出现其他提交，请核对后重试。');
    for (const file of editable) {
      const saved=await git('show',selected+':'+file);
      if (saved.code!==0||saved.output!==draft[file]) throw new Error('迁移提交与验收版本不一致。');
    }
    return selected;
  }

  function view(state,task,trainingResult,debugRun,selectedCase) {
    const challenge=portChallengeView(task,clock());
    if (challenge.active) return {title:inventoryPort.title,coverageChallenge:challenge};
    const last=task.attempts.findLast(item=>['check','deliver'].includes(item.action));
    const revision=hash(task.draft);
    const skills=last?.revision===revision?last.checks.filter(row=>row.js==='passed'&&row.python==='failed').map(row=>row.skill):[];
    const debugRuns=publicPortRuns(task,portSamples);
    const {logs,...latestSample}=debugRuns.findLast(item=>item.kind==='sample')||{};
    return {...inventoryPort,...inventoryPortStatus(state),directory,draft:task.draft,revision,samples:portSamples,
      practice:skills.map(id=>({id,...publicTraining(portTraining[id])})),
      latestSample:latestSample.id?latestSample:null,attempts:task.attempts.slice(-12),trainingResult,
      savedCases:task.cases||[],debugRuns:debugRuns.map(({id,kind,at,revision,commit,scenario,passed})=>
        ({id,kind,at,revision,commit,title:scenario.title,caseId:scenario.id,version:scenario.version,passed})),
      debugRun,selectedCase,coverage:portCoverageView(task),coverageChallenge:challenge};
  }
  async function committedDraft(task,commit) {
    if (!task.commit||commit!==task.commit) throw new Error('只能重跑已登记的 Python 交付提交。');
    await confirmRepository(directory);
    const files=await Promise.all(editable.map(async file=>{
      const result=await git('show',commit+':'+file);
      if (result.code!==0) throw new Error('已交付提交缺少 '+file+'。');
      return [file,result.output];
    }));
    return Object.fromEntries(files);
  }
  async function debug(state,task,body) {
    if (['coverage-read','coverage-export','coverage-lesson','coverage-practice'].includes(body.action)) {
      return handlePortCoverage(task,body,today(),(scenario,fault,model)=>coverageTrace(task,scenario,fault,model));
    }
    if (body.action==='case-save') {
      return view(state,task,undefined,undefined,savePortCase(task,body,today()).id);
    }
    if (body.action==='case-archive') {
      const item=task.cases?.find(entry=>entry.id===body.caseId);
      if (!item||item.version!==body.version||typeof body.archived!=='boolean') throw new Error('反例版本已更新，请重新读取。');
      item.archived=body.archived;
      item.version++;
      return view(state,task,undefined,undefined,item.id);
    }
    if (body.action==='debug-read'||body.action==='debug-export') {
      const runs=publicPortRuns(task,portSamples);
      if (body.action==='debug-read') {
        const run=runs.find(item=>item.id===body.runId);
        if (!run) throw new Error('找不到这次运行。');
        return {run};
      }
      if (!Array.isArray(body.runIds)||!body.runIds.length||body.runIds.length>30) {
        throw new Error('请选择 1 至 30 条运行记录。');
      }
      const selected=new Set(body.runIds);
      const records=runs.filter(item=>selected.has(item.id));
      if (records.length!==selected.size) throw new Error('部分记录已不可读取。');
      return {format:'devlabs-inventory-debug-1',sourceCommit:task.sourceCommit,
        records:body.includeLogs===true?records:records.map(({logs,...record})=>record)};
    }
    const scenario=task.cases?.find(item=>item.id===body.caseId);
    if (!scenario||scenario.archived||scenario.version!==body.version) throw new Error('请选择当前版本的未归档反例。');
    if (body.action==='coverage-run') {
      const coverageRun=await runPortCoverage(task,scenario,today(),(scenario,fault,model)=>coverageTrace(task,scenario,fault,model));
      return {...view(state,task),coverageRun};
    }
    const commit=body.action==='case-rerun'?body.commit:null;
    if (body.action==='case-run'&&task.commit) throw new Error('交付后请选择 Git 提交运行反例。');
    if (body.action==='case-run'&&hash(task.draft)!==body.revision) {
      throw new Error('草稿已更新，请同步草稿后运行反例。');
    }
    const draft=body.action==='case-rerun'?await committedDraft(task,commit):task.draft;
    const {js,python,diagnostics,publicEvidence}=await traces(task,draft,[scenario],{publicRun:true});
    const matching=report=>report&&scenario.steps.every(({prediction},index)=>
      Object.entries(prediction).every(([key,expected])=>isDeepStrictEqual(report[index][key],expected)));
    const run={id:randomUUID(),kind:commit?'rerun':'custom',sourceCommit:task.sourceCommit,commit,
      at:today(),revision:hash(draft),scenario:structuredClone(scenario),...publicEvidence,
      diagnostics,passed:Boolean(matching(js?.[0])&&matching(python?.[0])&&isDeepStrictEqual(js[0],python[0]))};
    (task.debugRuns||=[]).push(run);
    return view(state,task,undefined,run,scenario.id);
  }
  async function handle(state,body) {
    const challengeAction=['challenge-start','challenge-submit','challenge-end'].includes(body.action);
    const debugging=['case-save','case-archive','case-run','case-rerun','debug-read','debug-export',
      'coverage-run','coverage-read','coverage-export','coverage-lesson','coverage-practice'].includes(body.action);
    if (!challengeAction&&!debugging&&!['open','save','sample','check','deliver','train'].includes(body.action)) throw new Error('未知迁移操作。');
    if (!state.inventoryPort) {
      if (!state.inventoryRetest?.commit) throw new Error('请先完成网页库存复测，取得 JavaScript 对照提交。');
      if (body.action!=='open') throw new Error('请先打开迁移任务。');
      state.inventoryPort=await prepare(state.inventoryRetest.commit);
    }
    const task=state.inventoryPort;
    if (challengeAction) {
      await handlePortChallenge(task,body,clock(),(scenario,fault,model)=>coverageTrace(task,scenario,fault,model));
      return view(state,task);
    }
    if (task.coverageChallenge?.active&&body.action!=='open') throw new Error('独立任务进行中，请先提交或结束。');
    if (debugging) return debug(state,task,body);
    if (body.action==='open') return view(state,task);
    if (body.action==='train') {
      const lesson=Object.hasOwn(portTraining,body.skill)&&portTraining[body.skill];
      if (!lesson||!view(state,task).practice.some(item=>item.id===body.skill)||!lesson.options.includes(body.prediction)) {
        throw new Error('请选择可用的匹配训练，并填写预测。');
      }
      const {js}=await traces(task,task.draft,[lesson],{training:true});
      const reference=js?.[0]?.[lesson.predictionStep]?.status;
      const result={at:today(),skill:body.skill,prediction:body.prediction,actual:reference??null};
      task.training.push(result);
      return view(state,task,result);
    }
    const draft=body.draft;
    if (!draft||!editable.every(file=>typeof draft[file]==='string'&&draft[file].trim()&&draft[file].length<=16000)) {
      throw new Error('请保留两份 Python 文件，每份限 16000 字符。');
    }
    const proposed=Object.fromEntries(editable.map(file=>[file,draft[file]]));
    const revision=hash(proposed), current=hash(task.draft);
    if (task.commit) {
      if (body.action==='deliver'&&revision===current) return view(state,task);
      throw new Error('本次迁移已交付。');
    }
    if (revision!==current&&body.revision!==current) throw new Error('草稿已从其他页面更新，请读取并比较服务器版本。');
    if (body.action==='save') { task.draft=proposed;return view(state,task); }
    const sample=body.action==='sample'?portSamples.find(item=>item.id===body.sampleId):null;
    if (body.action==='sample'&&!sample) throw new Error('请选择公开样例。');
    const cases=sample?[sample]:portAssessment;
    const {js,python,runtime,diagnostics,publicEvidence}=await traces(task,proposed,cases,{publicRun:Boolean(sample)});
    task.draft=proposed;
    const checks=cases.map((item,index)=>{
      const expected=item.steps.map(step=>step.expected);
      const status=report=>!report?'unavailable':isDeepStrictEqual(report[index],expected)?'passed':'failed';
      return {title:item.title,skill:item.skill||item.id,js:status(js),python:status(python),
        parity:js&&python?isDeepStrictEqual(js[index],python[index]):null};
    });
    const attempt={id:randomUUID(),at:today(),revision,action:body.action,checks,passed:checks.every(row=>row.js==='passed'&&
      row.python==='passed'&&row.parity),runtime:runtime?.status,diagnostics};
    let debugRun;
    if (sample) {
      debugRun={...attempt,id:randomUUID(),kind:'sample',scenario:sample,sampleId:sample.id,sourceCommit:task.sourceCommit,
        ...publicEvidence};
      (task.debugRuns||=[]).push(debugRun);
    } else if (attempt.passed&&body.action==='deliver') {
      try { task.commit=await ship(task,proposed);task.completedAt=attempt.at; }
      catch(error) { attempt.deliveryError=error.message; }
    }
    task.attempts.push(attempt);
    return {...view(state,task,undefined,debugRun),attempt};
  }
  return async function dispatch(state,body) {
    if (state.inventoryPort?.coverageChallenge?.active) return handle(state,body);
    if (!receiptActions.has(body.action)||body.requestId===undefined) return handle(state,body);
    if (typeof body.requestId!=='string'||!/^[-a-zA-Z0-9]{16,80}$/.test(body.requestId)) {
      throw new Error('运行请求编号格式错误。');
    }
    const digest=createHash('sha256').update(JSON.stringify([
      body.action,body.revision,body.sampleId,body.caseId,body.version,body.commit,editable.map(file=>body.draft?.[file])
    ])).digest('hex');
    const found=state.inventoryPort?.runReceipts?.find(item=>item.requestId===body.requestId);
    if (found) {
      if (found.digest!==digest) throw new Error('运行请求编号已用于其他内容。');
      const task=state.inventoryPort;
      const debugRun=task.debugRuns?.find(item=>item.id===found.runId);
      const attempt=task.attempts.find(item=>item.id===found.attemptId);
      const coverageRun=task.coverageRuns?.find(item=>item.id===found.coverageId);
      return {...view(state,task,undefined,debugRun),attempt,coverageRun,receipt:{requestId:body.requestId,replayed:true}};
    }
    const result=await handle(state,body);
    const receipts=state.inventoryPort.runReceipts||=[];
    receipts.push({requestId:body.requestId,digest,runId:result.debugRun?.id,attemptId:result.attempt?.id,
      coverageId:result.coverageRun?.id});
    return {...result,receipt:{requestId:body.requestId,replayed:false}};
  };
}
