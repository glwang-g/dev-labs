import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { clubRetestStatus } from './club-challenge.mjs';
import {inventoryRetestVersion,inventoryRetestLabels} from './inventory-transfer.mjs';
import {inventoryRetestStatus} from './inventory-retest.mjs';

const blockers = ['unobserved', 'none', 'read-output', 'boundary', 'transition', 'requirements', 'counterexample', 'implementation', 'regression', 'git'];
const secondStates = ['unobserved', 'independent', 'assisted', 'not-entered'];
const helpKinds = ['unobserved', 'none', 'teacher', 'platform', 'ai', 'external'];
const transferStates = ['unobserved', 'independent', 'assisted', 'incomplete'];
const inventoryRetestChecks = Object.values(inventoryRetestLabels);
const gitCommit = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const pilotBaseline = ['functions','arrays','tests','git'];
export const pilotPractice = {
  boundary:{unitId:'debug',variant:0,reason:'社团报名时卡在恰好满员，练习用等于门槛的输入验证边界。'},
  counterexample:{unitId:'debug',variant:1,reason:'在社团项目中未能构造有效反例，练习用多条记录暴露循环过早返回。'}
};
export const retestPractice = {
  capacity:{unitId:'debug',variant:0,reason:'复测遇到容量边界，补练刚好等于限制和边界两侧的验证。'},
  order:{unitId:'debug',variant:1,reason:'复测遇到顺序或选择问题，补练按顺序处理多条记录并用反例验证。'}
};

export function recordClubPilot(state, body, writable = true) {
  const fields = body.sessionId ? {sessionId:body.sessionId} : {};
  if (body.kind==='inventory-retest') {
    if (!state.inventoryProject?.commit) throw new Error('学员交付库存迁移任务后可登记复测。');
    let report;
    try { report=JSON.parse(body.report); }
    catch { throw new Error('请粘贴复测工具输出的完整 JSON 报告。'); }
    if (report?.version!==inventoryRetestVersion || typeof report.commit!=='string' || !gitCommit.test(report.commit) ||
        typeof report.baseline!=='string' || !gitCommit.test(report.baseline) || report.commit===report.baseline ||
        !Array.isArray(report.checks) || report.checks.length!==inventoryRetestChecks.length ||
        !inventoryRetestChecks.every((label,index)=>report.checks[index]?.label===label &&
          typeof report.checks[index]?.passed==='boolean') ||
        report.passed!==report.checks.every(check=>check.passed)) {
      throw new Error('复测报告的版本、提交标识或四项检查结果不符。');
    }
    if (!helpKinds.includes(body.help)) throw new Error('请选择现场帮助情况。');
    const note=String(body.note??'').trim();
    if (note.length>2000) throw new Error('追问或现场备注不能超过 2000 字符。');
    const {version,commit,baseline,passed}=report;
    Object.assign(fields,{kind:body.kind,help:body.help,note,
      report:{version,commit,baseline,passed,checks:report.checks.map(({label,passed})=>({label,passed}))}});
  } else if (body.kind==='baseline') {
    if (!body.sessionId || !pilotBaseline.every(key=>['','yes','no'].includes(body[key]))) throw new Error('请选择有效的试教基线。');
    Object.assign(fields,{kind:body.kind, baseline:Object.fromEntries(pilotBaseline.map(key=>[key,body[key]||null]))});
  } else if (['pause','resume','intervention'].includes(body.kind)) {
    if (!body.sessionId) throw new Error('请选中试教场次再记录现场动作。');
    fields.kind=body.kind;
    if (body.kind==='intervention') {
      if (!blockers.slice(2).includes(body.blocker)) throw new Error('请选择教师介入的原因。');
      fields.blocker=body.blocker;
      fields.help='teacher';
    }
  } else {
    if (body.kind || !blockers.includes(body.blocker) || !secondStates.includes(body.second) ||
        !helpKinds.includes(body.help) || !transferStates.includes(body.transfer)) throw new Error('请选择有效的卡点、第二关接续、帮助方式与变式表现。');
    const note = String(body.note ?? '').trim();
    if (note.length > 2000) throw new Error('现场备注不能超过 2000 字符。');
    if ([body.blocker, body.second, body.help, body.transfer].every(value => value === 'unobserved') && !note) throw new Error('请至少填写一项现场观察。');
    Object.assign(fields,{blocker:body.blocker,second:body.second,help:body.help,transfer:body.transfer,note});
  }
  if (body.requestId !== undefined && (typeof body.requestId !== 'string' || !uuid.test(body.requestId))) {
    throw new Error('观察请求编号无效。');
  }
  const existing = body.requestId && state.clubPilot?.find(entry=>entry.id===body.requestId);
  if (existing) {
    const {id,at,...saved}=existing;
    if (!isDeepStrictEqual(saved,fields)) throw new Error('同一观察请求已保存，内容不能更改。');
    return existing;
  }
  if (!writable) throw new Error('该场次已结束，不能新增观察。');
  if (['pause','resume'].includes(fields.kind)) {
    const last=state.clubPilot?.findLast(entry=>entry.sessionId===body.sessionId && ['pause','resume'].includes(entry.kind));
    if ((fields.kind==='pause') === (last?.kind==='pause')) throw new Error('该学员当前状态无法执行此操作，请刷新后再试。');
  }
  const observation = { id: body.requestId || randomUUID(), at: new Date().toISOString(), ...fields };
  (state.clubPilot ||= []).push(observation);
  return observation;
}

function elapsed(start, end) {
  const seconds = Math.round((Date.parse(end) - Date.parse(start)) / 1000);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

function interruptions(records, end) {
  let pausedAt, total=0, seen=false;
  for (const entry of records) {
    if (entry.kind==='pause') { pausedAt=entry.at; seen=true; }
    if (entry.kind==='resume' && pausedAt) { total+=Date.parse(entry.at)-Date.parse(pausedAt); pausedAt=null; }
  }
  if (pausedAt) total+=Math.max(0,Date.parse(end)-Date.parse(pausedAt));
  return {seconds:seen?Math.round(total/1000):null, paused:Boolean(pausedAt)};
}

export function pilotMilestone({step,action,outcome,detail,at}) {
  if (action==='signup' || (action==='next' && step===0)) return {kind:'first-run', at};
  if (action==='hint') return {kind:'hint', step, level:detail, at};
  if (action==='trial' && ['reproduced','passed'].includes(outcome)) return {kind:'counterexample', at};
}

export function pilotReadiness(state) {
  const project=state?.clubProject;
  return project?.deliveredAt || project?.step===3 ? 'delivered' :
    project?.signupPassedAt ? 'fixed' : project?.startedAt ? 'opened' : 'fresh';
}

export function clubPilotSummary(state, session, now=Date.now()) {
  const project = state?.clubProject;
  const challenge = project?.challenge;
  const inWindow = at => !session || Boolean(at && at >= session.startedAt && (!session.endedAt || at <= session.endedAt));
  const attempts = (challenge?.attempts || []).filter(attempt=>inWindow(attempt.at)&&attempt.action==='challenge-check');
  const hintTimes = project?.pilotHints ?? (project?.observations || []).filter(entry=>entry.action==='hint').map(entry=>entry.at);
  const retest = challenge?.retest;
  const retestChecks = (retest?.attempts || []).filter(attempt=>inWindow(attempt.at));
  const lastRetest=retest?.attempts.at(-1);
  const records = (state?.clubPilot || []).filter(entry=>session?entry.sessionId===session.id:!entry.sessionId);
  const inventory=state?.inventoryProject;
  const inventoryRetest=inventoryRetestStatus(state,now);
  const observations=records.filter(entry=>!entry.kind || entry.kind==='intervention');
  const milestones = Object.values(project?.pilotMilestones ??
    Object.fromEntries((project?.observations || []).map(pilotMilestone).filter(Boolean).reverse()
      .map(item=>[JSON.stringify([item.kind,item.step,item.level]),item])));
  const timeline = [
    {kind:'opened',at:project?.startedAt}, ...milestones,
    {kind:'first-fix',at:project?.signupPassedAt}, {kind:'second-entered',at:project?.secondStartedAt},
    {kind:'delivered',at:project?.deliveredAt}, {kind:'challenge-passed',at:challenge?.passedAt},
    {kind:'retest-passed',at:retest?.passedAt}
  ].filter(entry=>entry.at && inWindow(entry.at))
    .concat(observations.filter(entry=>entry.note).map(({at,note})=>({kind:'observation',at,note})))
    .concat(records.filter(entry=>['pause','resume','intervention'].includes(entry.kind))
      .map(({kind,at,blocker})=>({kind,at,blocker})))
    .sort((left,right)=>left.at.localeCompare(right.at));
  return {
    firstFixSeconds: inWindow(project?.startedAt)&&inWindow(project?.signupPassedAt)?elapsed(project?.startedAt, project?.signupPassedAt):null,
    secondEnteredAt: inWindow(project?.secondStartedAt)?project?.secondStartedAt ?? null:null,
    delivered: session?inWindow(project?.deliveredAt):Boolean(project?.deliveredAt || project?.step === 3),
    hints: session?hintTimes.filter(inWindow).length:
      Object.values(project?.hints || {}).reduce((sum, count) => sum + count, 0),
    challenge: {
      state: challenge?.passedAt&&inWindow(challenge.passedAt) ? 'passed' :
        attempts.length||(challenge&&inWindow(challenge.startedAt)) ? 'started' : 'not-started',
      checks: attempts.length,
      ...(attempts.length ? { lastResult: attempts.at(-1).status } : {})
    },
    retest: {
      state: retest?.passedAt&&inWindow(retest.passedAt) ? 'passed' :
        retestChecks.length || (retest&&inWindow(retest.startedAt)) ? 'started' : 'not-started',
      checks:retestChecks.length
    },
    observations, timeline, baseline:records.findLast(entry=>entry.kind==='baseline')?.baseline,
    guidedPracticeCount:(state?.guidedPractice||[]).filter(entry=>inWindow(entry.at)&&
      ['signup-capacity','cancel-counterexample'].includes(entry.exercise)).length,
    interruptions:interruptions(records,session?.endedAt||new Date().toISOString()),
    firstIntervention:records.find(entry=>entry.kind==='intervention')?.at,
    retestSchedule:clubRetestStatus(challenge),
    retestPractice:lastRetest?.failedSkills?.length ? {attemptId:lastRetest.id,skills:lastRetest.failedSkills,
      assignments:(state?.teaching?.assignments||[]).filter(a=>a.clubRetestAttemptId===lastRetest.id)
        .map(({clubRetestSkill,status})=>({skill:clubRetestSkill,status}))} : undefined,
    retestFollowup:retest?.followup?.passedAt?'passed':retest?.followup?'started':undefined,
    projectReview:{
      clubCommit:project?.commit||null,
      inventory:inventory?.commit?{
        commit:inventory.commit,deliveredAt:inventoryRetest.deliveredAt,dueAt:inventoryRetest.dueAt,
        due:Boolean(inventoryRetest.dueAt&&now>=Date.parse(inventoryRetest.dueAt))
      }:null,
      automatic:inventoryRetest?.commit?{commit:inventoryRetest.commit,completedAt:inventoryRetest.completedAt,
        revisions:state.inventoryRetest.revisions?.map(({commit,parent,completedAt})=>({commit,parent,completedAt}))||[],
        checks:state.inventoryRetest.attempts?.findLast(attempt=>attempt.action==='deliver'&&attempt.passed)?.checks||[]}:null,
      port:state?.inventoryPort?.commit?{
        commit:state.inventoryPort.commit,sourceCommit:state.inventoryPort.sourceCommit,completedAt:state.inventoryPort.completedAt,
        checks:state.inventoryPort.attempts?.findLast(attempt=>attempt.action==='deliver'&&attempt.passed)?.checks||[]
      }:null,
      reviews:(state?.clubPilot||[]).filter(entry=>entry.kind==='inventory-retest')
    },
    deliveryReview:project?.deliveryReview,
    canReviewDelivery:Boolean(project?.commit || project?.deliveryReview?.commit),
    canReviewLines:Boolean(project?.commit),
    linkedPractice:(state?.teaching?.assignments||[]).filter(a=>observations.some(o=>o.id===a.pilotObservationId))
      .map(({id,pilotObservationId,status,unitId,concept})=>({id,pilotObservationId,status,unitId,concept}))
  };
}

export function createPilotSessions(root) {
  const directory = path.join(root, 'club-pilot-sessions');
  const filename = owner => path.join(directory, owner + '.json');
  let writes = Promise.resolve();
  async function list(owner) {
    try { return JSON.parse(await fs.readFile(filename(owner), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
  }
  function change(owner, body, allowed, revision) {
    const operation = writes.catch(()=>{}).then(async () => {
      const sessions = await list(owner);
      let selected;
      if (body.action === 'create') {
        const title = String(body.title ?? '').trim();
        const learners = Array.isArray(body.learners)?[...new Set(body.learners)]:[];
        if (!title || title.length>80 || learners.length<1 || learners.length>3 || learners.some(id=>!allowed.includes(id))) {
          throw new Error('请填写场次名称，并选择 1 至 3 位当前可访问的学员。');
        }
        if (body.requestId !== undefined && (typeof body.requestId!=='string'||!uuid.test(body.requestId))) throw new Error('场次请求编号无效。');
        selected = body.requestId && sessions.find(session=>session.id===body.requestId);
        if (selected) {
          if (selected.title!==title || !isDeepStrictEqual(selected.learners,learners)) throw new Error('同一场次请求的内容不能更改。');
          return selected;
        }
        if(sessions.some(session=>!session.endedAt&&session.learners.some(id=>learners.includes(id)))) {
          throw new Error('所选学员已在进行中的场次，请先结束原场次。');
        }
        selected={id:body.requestId||randomUUID(),title,learners,startedAt:new Date().toISOString(),revision};
        sessions.push(selected);
      } else if (body.action === 'close') {
        selected=sessions.find(session=>session.id===body.sessionId);
        if (!selected) throw new Error('找不到试教场次。');
        selected.endedAt ||= new Date().toISOString();
      } else if (body.action==='next-change') {
        selected=sessions.find(session=>session.id===body.sessionId);
        if (!selected) throw new Error('找不到试教场次。');
        if (!['','signup-hint','counterexample-task','handoff-task','delivery-instructions'].includes(body.nextChange)) {
          throw new Error('请选择有效的下轮调整项。');
        }
        selected.nextChange=body.nextChange||null;
      } else throw new Error('未知场次操作。');
      await fs.mkdir(directory,{recursive:true,mode:0o700});
      const target = filename(owner);
      await fs.writeFile(target + '.tmp',JSON.stringify(sessions));
      await fs.rename(target + '.tmp',target);
      return selected;
    });
    writes=operation;
    return operation;
  }
  return {list,change};
}
