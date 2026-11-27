import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const blockers = ['unobserved', 'none', 'read-output', 'boundary', 'transition', 'requirements', 'counterexample', 'implementation', 'regression', 'git'];
const secondStates = ['unobserved', 'independent', 'assisted', 'not-entered'];
const helpKinds = ['unobserved', 'none', 'teacher', 'platform', 'ai', 'external'];
const transferStates = ['unobserved', 'independent', 'assisted', 'incomplete'];

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function recordClubPilot(state, body, writable = true) {
  if (!blockers.includes(body.blocker) || !secondStates.includes(body.second) ||
      !helpKinds.includes(body.help) || !transferStates.includes(body.transfer)) {
    throw new Error('请选择有效的卡点、第二关接续、帮助方式与变式表现。');
  }
  const note = String(body.note ?? '').trim();
  if (note.length > 2000) throw new Error('现场备注不能超过 2000 字符。');
  if ([body.blocker, body.second, body.help, body.transfer].every(value => value === 'unobserved') && !note) {
    throw new Error('请至少填写一项现场观察。');
  }
  if (body.requestId !== undefined && (typeof body.requestId !== 'string' || !uuid.test(body.requestId))) {
    throw new Error('观察请求编号无效。');
  }
  const fields = { blocker: body.blocker, second: body.second, help: body.help, transfer: body.transfer,
    note, ...(body.sessionId ? {sessionId:body.sessionId} : {}) };
  const existing = body.requestId && state.clubPilot?.find(entry=>entry.id===body.requestId);
  if (existing) {
    const {id,at,...saved}=existing;
    if (!isDeepStrictEqual(saved,fields)) throw new Error('同一观察请求已保存，内容不能更改。');
    return existing;
  }
  if (!writable) throw new Error('该场次已结束，不能新增观察。');
  const observation = { id: body.requestId || randomUUID(), at: new Date().toISOString(), ...fields };
  (state.clubPilot ||= []).push(observation);
  return observation;
}

function elapsed(start, end) {
  const seconds = Math.round((Date.parse(end) - Date.parse(start)) / 1000);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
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

export function clubPilotSummary(state, session) {
  const project = state?.clubProject;
  const challenge = project?.challenge;
  const inWindow = at => !session || Boolean(at && at >= session.startedAt && (!session.endedAt || at <= session.endedAt));
  const attempts = (challenge?.attempts || []).filter(attempt=>inWindow(attempt.at)&&attempt.action==='challenge-check');
  const hintTimes = project?.pilotHints ?? (project?.observations || []).filter(entry=>entry.action==='hint').map(entry=>entry.at);
  const retest = challenge?.retest;
  const retestChecks = (retest?.attempts || []).filter(attempt=>inWindow(attempt.at));
  const observations = (state?.clubPilot || []).filter(entry=>session?entry.sessionId===session.id:!entry.sessionId);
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
    observations, timeline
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
  function change(owner, body, allowed) {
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
        selected={id:body.requestId||randomUUID(),title,learners,startedAt:new Date().toISOString()};
        sessions.push(selected);
      } else if (body.action === 'close') {
        selected=sessions.find(session=>session.id===body.sessionId);
        if (!selected) throw new Error('找不到试教场次。');
        selected.endedAt ||= new Date().toISOString();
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
