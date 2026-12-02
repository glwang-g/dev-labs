import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {inventoryRetest} from './curriculum.mjs';
import {inventoryRetestLabels as labels,inventoryRetestVersion} from './inventory-transfer.mjs';

const delay=7*24*60*60*1000;
const draftRevision=draft=>createHash('sha256').update(JSON.stringify([draft.code,draft.regression])).digest('hex');
const regressionRevision=text=>createHash('sha256').update(text).digest('hex');
const files={'store.cjs':'code','regression.cjs':'regression'};
const requestPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function inventoryDeliveryEvidence(progress) {
  if (!progress?.commit) return null;
  return {commit:progress.commit,baseline:progress.baseline,
    comments:progress.comments||[],receipts:progress.receipts||[],revisions:progress.revisions||[]};
}

export function inventoryRetestStatus(state,now=Date.now()) {
  const project=state?.inventoryProject;
  if (!project?.commit) return null;
  const deliveredAt=project.firstDeliveredAt||project.deliveredAt;
  const timestamp=Date.parse(deliveredAt);
  const dueAt=Number.isFinite(timestamp)?new Date(timestamp+delay).toISOString():null;
  const progress=state.inventoryRetest;
  const pending=progress?.comments?.filter(note=>note.events.at(-1).status==='open')||[];
  return {
    deliveredAt:dueAt?deliveredAt:null,
    dueAt,
    status:progress?.commit?'completed':progress?'started':!dueAt?'unknown':now>=timestamp+delay?'available':'scheduled',
    commit:progress?.commit||null,
    completedAt:progress?.completedAt||null,
    pendingReviews:pending.length,pendingReviewCommit:pending.at(-1)?.commit||null
  };
}

export function createInventoryRetest({directory,template,tool,command,clock=Date.now}) {
  const baselineSource=path.join(template,'store-retry-broken.cjs');
  const git=(...args)=>command('git',['-c','core.hooksPath=/dev/null',...args],{cwd:directory});
  async function checkRepository() {
    const root=await fs.lstat(directory);
    const metadata=await fs.lstat(path.join(directory,'.git')).catch(error=>{if(error.code!=='ENOENT')throw error;});
    if (!root.isDirectory()||!metadata?.isDirectory()||await fs.realpath(directory)!==directory) {
      throw new Error('库存复测需要独立的本机 Git 仓库。');
    }
    const top=await git('rev-parse','--show-toplevel');
    if (top.code!==0||top.output.trim()!==directory) throw new Error('库存复测不能使用外部 Git 仓库。');
  }
  function view(state,progress) {
    const scene=progress.revisionDraft||progress;
    return {...inventoryRetest,...inventoryRetestStatus(state,clock()),directory,draft:scene.draft,
      revision:draftRevision(scene.draft),sceneId:progress.revisionDraft?.id,
      parent:progress.revisionDraft?.parent,baseline:progress.baseline,attempts:scene.attempts?.slice(-20)||[],
      delivery:inventoryDeliveryEvidence(progress),
      reproduction:scene.reproduction?.revision===regressionRevision(scene.draft.regression)?scene.reproduction:null};
  }
  async function check(temporary,script,args,{net=false,expected=0,label}={}) {
    const result=await command(process.execPath,['--permission','--allow-fs-read='+temporary,
      '--allow-fs-read='+template,...(net?['--allow-net']:[]),'--max-old-space-size=96',
      path.join(template,script),...args],{cwd:temporary,timeout:6000});
    return {label,passed:result.code===expected,outcome:result.code===null?'unavailable':result.code===expected?'passed':'failed',
      code:result.code};
  }
  async function checkDraft(draft,reproductionOnly=false) {
    const temporary=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-inventory-reproduction-')));
    try {
      const regressionFile=path.join(temporary,'regression.cjs');
      await fs.writeFile(regressionFile,draft.regression);
      const baseline=await check(temporary,'run-regression.cjs',[baselineSource,regressionFile],{expected:3,label:labels.baseline});
      if (reproductionOnly) return [baseline];
      const codeFile=path.join(temporary,'store.cjs');
      await fs.writeFile(codeFile,draft.code);
      return [baseline,
        await check(temporary,'run-regression.cjs',[codeFile,regressionFile],{label:labels.submission}),
        await check(temporary,'retry-check.cjs',[codeFile],{label:labels.retry}),
        await check(temporary,'check.cjs',[codeFile,'481'],{net:true,label:labels.regression})];
    } finally { await fs.rm(temporary,{recursive:true,force:true}); }
  }
  async function snapshot(commit) {
    await checkRepository();
    const result={};
    for (const [file,key] of Object.entries(files)) {
      const entry=await git('ls-tree',commit,'--',file);
      const source=await git('show',commit+':'+file);
      if (entry.code!==0||!/^100(?:644|755) blob /.test(entry.output)||source.code!==0) {
        throw new Error('已交付提交缺少可读取的 '+file+'。');
      }
      result[key]=source.output;
    }
    return result;
  }
  async function review(progress,body,teacher) {
    if (!progress?.commit) throw new Error('交付后可以查看这次提交的差异。');
    const commit=body.commit??progress.commit;
    const revision=progress.revisions?.find(entry=>entry.commit===commit);
    if (commit!==progress.commit&&!revision) throw new Error('只能查看已登记的交付提交。');
    const at=new Date(clock()).toISOString();
    const {action,requestId}=body;
    if (requestId!==undefined&&(typeof requestId!=='string'||!requestPattern.test(requestId))) {
      throw new Error('请求编号无效。');
    }
    if (action==='delivery-recheck') {
      const previous=progress.receipts?.find(receipt=>requestId&&receipt.id===requestId);
      if (previous&&previous.commit!==commit) throw new Error('同一复查请求不能换提交。');
      if (!previous) {
        const checks=(await checkDraft(await snapshot(commit))).map(({code,...result})=>result);
        (progress.receipts||=[]).push({id:requestId||randomUUID(),commit,at,checks,passed:checks.every(result=>result.passed)});
      }
      return inventoryDeliveryEvidence(progress);
    }
    if (action==='delivery-comment') {
      if (!teacher) throw new Error('只有教师可登记审阅意见。');
      const line=Number(body.line), note=typeof body.note==='string'?body.note.trim():'', file=body.file;
      if (!Object.hasOwn(files,file)||!Number.isInteger(line)||line<1||!note||note.length>1500) {
        throw new Error('请选择文件和行号，并填写 1 至 1500 字的意见。');
      }
      const entry={commit,file,line,note};
      const existing=progress.comments?.find(comment=>requestId&&comment.id===requestId);
      if (existing) {
        const {id,events,...saved}=existing;
        if (!isDeepStrictEqual(entry,saved)) throw new Error('同一请求不能更改已保存的审阅意见。');
      } else {
        const content=(await snapshot(commit))[files[file]];
        if (line>content.replace(/\n$/,'').split('\n').length) throw new Error('行号超出指定提交中的文件范围。');
        (progress.comments||=[]).push({...entry,id:requestId||randomUUID(),events:[{status:'open',at}]});
      }
      return inventoryDeliveryEvidence(progress);
    }
    if (action==='delivery-comment-status') {
      if (!teacher) throw new Error('只有教师可更新审阅意见状态。');
      const comment=progress.comments?.find(item=>item.commit===commit&&item.id===body.commentId);
      if (!comment||!['open','resolved'].includes(body.status)) throw new Error('请选择有效的审阅意见和状态。');
      const receipt=comment.events.find(event=>requestId&&event.id===requestId);
      if (receipt&&receipt.status!==body.status) throw new Error('同一请求不能更改已记录的状态。');
      const unchanged=comment.events.at(-1).status===body.status;
      if (!receipt&&(!unchanged||requestId)) {
        comment.events.push({id:requestId||randomUUID(),status:body.status,at,...(unchanged?{unchanged}: {})});
      }
      return inventoryDeliveryEvidence(progress);
    }
    const content=await snapshot(commit);
    const parent=revision?.parent||progress.baseline;
    const patches=await Promise.all(Object.keys(files).map(file=>git(
      'diff','--no-ext-diff','--no-textconv',parent,commit,'--',file)));
    if (patches.some(result=>result.code!==0)) throw new Error('暂时无法读取已交付提交的差异。');
    return {...inventoryDeliveryEvidence(progress),commit,parent,diff:patches.map(result=>result.output).join(''),files:Object.fromEntries(
      Object.entries(files).map(([file,key])=>[file,content[key]]))};
  }
  async function deliver(progress,draft,parent) {
    await checkRepository();
    const head=await git('rev-parse','HEAD');
    if (head.code!==0) throw new Error('暂时无法读取复测 Git 仓库。');
    const commit=head.output.trim();
    const expectedFiles=Object.entries(files).map(([file,key])=>[file,draft[key]]);
    if (commit===parent) {
      const previous=parent===progress.baseline?{code:await fs.readFile(baselineSource,'utf8')}:await snapshot(parent);
      for (const [file,source] of expectedFiles) {
        const target=path.join(directory,file);
        const info=await fs.lstat(target).catch(error=>{if(error.code!=='ENOENT')throw error;});
        if (!info&&!Object.hasOwn(previous,files[file])) continue;
        if (!info?.isFile()) throw new Error('复测仓库中的 '+file+' 需要是普通文件。');
        const content=await fs.readFile(target,'utf8');
        if (content!==source&&content!==previous[files[file]]) {
          throw new Error('复测仓库中的 '+file+' 已在其他编辑器改动，已保留磁盘内容。');
        }
      }
      for (const [file,source] of expectedFiles) await fs.writeFile(path.join(directory,file),source);
      const added=await git('add','--','store.cjs','regression.cjs');
      if (added.code!==0) throw new Error('无法暂存复测文件。');
      const committed=await git('-c','user.name=DevLabs Learner','-c','user.email=learner@devlabs.local',
        '-c','commit.gpgsign=false','commit','-qm',parent===progress.baseline?
          'fix: allow retry after inventory shortage':'fix: revise inventory retry submission',
        '--only','--','store.cjs','regression.cjs');
      if (committed.code!==0) throw new Error('无法创建复测 Git 提交。');
    }
    const latest=await git('rev-parse','HEAD');
    if (latest.code!==0) throw new Error('无法读取复测提交标识。');
    const finalCommit=latest.output.trim();
    const previous=await git('rev-list','--parents','-n','1',finalCommit);
    const paths=await git('diff-tree','--no-commit-id','--name-only','-r',finalCommit);
    if (previous.code!==0||previous.output.trim()!==finalCommit+' '+parent||paths.code!==0||!paths.output.trim()||
        paths.output.trim().split('\n').some(file=>!Object.hasOwn(files,file))) {
      throw new Error('复测仓库已有其他提交，请保留现有文件并核对交付记录。');
    }
    for (const [file,source] of expectedFiles) {
      const saved=await git('show',finalCommit+':'+file);
      if (saved.code!==0||saved.output!==source) throw new Error('提交内容与验收版本不一致。');
    }
    return finalCommit;
  }
  return async function handle(state,body,{teacher=false}={}) {
    if (['delivery-diff','delivery-recheck','delivery-comment','delivery-comment-status'].includes(body.action)) {
      return review(state.inventoryRetest,body,teacher);
    }
    const status=inventoryRetestStatus(state,clock());
    if (!status || ['scheduled','unknown'].includes(status.status)) {
      throw new Error(status?.dueAt?'库存复测将在首次交付七天后开放。':'需要可确认日期的库存交付记录。');
    }
    if (!['open','save','reproduce','check','deliver','start-revision'].includes(body.action)) {
      throw new Error('未知的库存复测操作。');
    }
    let progress=state.inventoryRetest;
    if (!progress) {
      if (body.action!=='open') throw new Error('请先打开库存复测。');
      try { await fs.lstat(directory); }
      catch(error) {
        if (error.code!=='ENOENT') throw error;
        const prepared=await command(process.execPath,[tool,'prepare',directory]);
        if (prepared.code!==0) throw new Error('无法创建复测仓库。'+prepared.output.trim());
      }
      await checkRepository();
      const base=await git('rev-parse','--verify','refs/tags/devlabs-'+inventoryRetestVersion+'^{commit}');
      if (base.code!==0 || !/^[0-9a-f]{40,64}$/.test(base.output.trim())) throw new Error('找不到本次复测的 Git 基线。');
      const original=await git('show',base.output.trim()+':store.cjs');
      if (original.code!==0 || original.output!==await fs.readFile(baselineSource,'utf8')) {
        throw new Error('复测仓库的基线和任务版本不符。');
      }
      progress=state.inventoryRetest={version:inventoryRetestVersion,baseline:base.output.trim(),
        startedAt:new Date(clock()).toISOString(),draft:{code:original.output,regression:''}};
    }
    if (body.action==='open') return view(state,progress);
    if (body.action==='start-revision') {
      if (!progress.commit) throw new Error('请先完成首次交付。');
      const parent=progress.revisions?.at(-1)?.commit||progress.commit;
      if (body.parent!==parent) throw new Error('交付版本已更新，请打开最新版本再开始修订。');
      progress.revisionDraft ||= {id:randomUUID(),parent,draft:await snapshot(parent),startedAt:new Date(clock()).toISOString()};
      return view(state,progress);
    }
    const draft={code:body.code,regression:body.regression};
    if (typeof draft.code!=='string'||!draft.code.trim()||draft.code.length>16000||
        typeof draft.regression!=='string'||draft.regression.length>16000) throw new Error('请保留可运行代码，两份文件各限 16000 字符。');
    const revision=draftRevision(draft);
    const candidate=progress.revisionDraft;
    if (progress.commit&&(!candidate||body.sceneId!==candidate.id)) {
      const receipt=body.sceneId?progress.revisions?.find(entry=>entry.id===body.sceneId)?.fingerprint:
        draftRevision(progress.draft);
      if (body.action==='deliver'&&revision===receipt) return view(state,progress);
      throw new Error('当前草稿已交付或版本已更新，请重新打开。');
    }
    const scene=candidate||progress;
    const current=draftRevision(scene.draft);
    if (revision!==current&&body.revision!==current) throw new Error('另一页面已更新复测草稿，请先比较版本。');
    if (body.action==='save') {
      scene.draft=draft;
      return view(state,progress);
    }
    if (!draft.regression.trim()) throw new Error('请先写一条自建反例。');
    const results=await checkDraft(draft,body.action==='reproduce');
    const baseline=results[0];
    scene.draft=draft;
    scene.reproduction={revision:regressionRevision(draft.regression),at:new Date(clock()).toISOString(),
      status:baseline.passed?'reproduced':baseline.code===0?'passes-baseline':'unavailable'};
    if (body.action==='reproduce') return view(state,progress);
    const checks=results.map(({code,...result})=>result);
    const attempt={revision,at:new Date(clock()).toISOString(),checks,passed:checks.every(result=>result.passed),
      action:body.action};
    (scene.attempts||=[]).push(attempt);
    if (body.action==='deliver'&&attempt.passed) {
      try {
        const parent=candidate?.parent||progress.baseline;
        if (candidate&&revision===draftRevision(await snapshot(parent))) throw new Error('请先完成修订，当前两份文件与上次交付一致。');
        const commit=await deliver(progress,draft,parent);
        if (candidate) {
          (progress.revisions||=[]).push({id:candidate.id,parent,commit,completedAt:attempt.at,
            fingerprint:revision,attempts:candidate.attempts});
          delete progress.revisionDraft;
        } else {
          progress.commit=commit;
          progress.completedAt=attempt.at;
        }
      } catch (error) {
        attempt.deliveryError=error.message;
      }
    }
    return view(state,progress);
  };
}
