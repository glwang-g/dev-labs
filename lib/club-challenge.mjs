import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { clubChallenge } from './curriculum.mjs';

const roster = (confirmed, waiting, capacity = 3) => ({ capacity, confirmed, waiting });
const names = value => String(value ?? '').split(/[，,]/).map(name => name.trim()).filter(Boolean);
const fields = ['confirmed', 'waiting', 'cancelName', 'expectedConfirmed', 'expectedWaiting'];
const formDraft = form => Object.fromEntries(fields.map(field => [field, String(form?.[field] ?? '').slice(0, 450)]));

function counterexample(form) {
  const confirmed = names(form.confirmed);
  const waiting = names(form.waiting);
  const name = form.cancelName.trim();
  const everyone = [...confirmed, ...waiting];
  if (confirmed.length > 3 || everyone.length > 12 || everyone.some(person => person.length > 30) ||
      new Set(everyone).size !== everyone.length || !waiting.includes(name)) {
    return { status: 'invalid-input' };
  }
  const activity = roster(confirmed, waiting);
  const expected = roster(names(form.expectedConfirmed), names(form.expectedWaiting));
  const after = roster(confirmed, waiting.filter(person => person !== name));
  if (!isDeepStrictEqual(expected, after)) return { status: 'wrong-expectation' };
  return { status: 'accepted', test: { name: '学员反例', args: [activity, name], expected } };
}

const inputs = [
  [roster(['明明'], ['小甲', '小乙', '小丙']), '小乙'],
  [roster(['明明', '嘉嘉'], ['小甲', '小乙'], 4), '小甲'],
  [roster(['明明'], ['小甲', '小乙'], 1), '小乙'],
  [roster(['明明'], ['小甲', '小乙']), '明明'],
  [roster(['明明'], ['小甲']), '陌生人'],
  [roster(['明明'], []), '小甲']
];
const checks = inputs.map(([activity, name], index) => ({
  name: '候补取消检查 ' + (index + 1),
  args: [activity, name],
  expected: { ...activity, waiting: activity.waiting.filter(person => person !== name) }
}));
const now = () => new Date().toISOString();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const retestDelay = 7 * 86400000;
const retestCases = [
  { args:[roster(['甲'], ['乙','丙','丁','戊']), ['戊','丁','丙']], expected:roster(['甲','丙','丁'], ['乙','戊']) },
  { args:[roster([], ['甲','乙','丙'], 4), ['无关','乙']], expected:roster(['乙'], ['甲','丙'], 4) },
  { args:[roster(['甲'], ['乙','丙'], 1), ['乙','丙']], expected:roster(['甲'], ['乙','丙'], 1) },
  { args:[roster([], ['甲','乙'], 1), ['乙','甲']], expected:roster(['甲'], ['乙'], 1) },
  { args:[roster([], ['甲']), []], expected:roster([], ['甲']) },
  { args:[roster(['甲'], []), ['乙']], expected:roster(['甲'], []) }
].map((item, index) => ({...item, name:'补位检查 '+(index+1),
  skillKeys:[['capacity','order'],['order'],['capacity'],['order'],['order'],['capacity']][index]}));
const followupCases=[
  {args:[roster(['已入'],['丙','乙','甲'],5),['甲','乙','丙'],2],expected:roster(['已入','丙','乙'],['甲'],5)},
  {args:[roster(['已入'],['丙','乙','甲'],2),['乙','甲'],3],expected:roster(['已入','乙'],['丙','甲'],2)},
  {args:[roster([],['甲','乙']),['乙','甲'],0],expected:roster([],['甲','乙'])}
].map((item,index)=>({...item,name:'补练复查 '+(index+1)}));

export function clubFollowupReady(assignments=[]) {
  const linked=assignments.filter(item=>item.clubRetestAttemptId);
  return linked.length>0&&linked.every(item=>item.status==='completed');
}

function executionIssue(result) {
  if (result.diagnostic?.kind === 'syntax') return 'syntax-error';
  if (result.diagnostic?.kind === 'timeout' || /执行超时/.test(result.error || '')) return 'timeout';
  if (result.diagnostic && result.error) return 'code-error';
  if ((!result.checks.length || result.status === 'unassessed') && !result.passed) return 'execution-unavailable';
  return null;
}

function editorLocation(result, code, offset = 0) {
  const source = result?.diagnostic;
  const line = source?.line - offset;
  const row = code.split('\n')[line-1];
  if (!Number.isInteger(line) || row === undefined) return undefined;
  const column = Number.isInteger(source.column) && source.column > 0 && source.column <= row.length+1 ? source.column : null;
  return { line, column, approximate:Boolean(source.approximate) };
}

function retestDue(challenge) {
  return new Date(Date.parse(challenge.passedAt) + retestDelay).toISOString();
}

export function clubRetestStatus(challenge) {
  if (!challenge?.passedAt) return null;
  const dueAt=retestDue(challenge);
  const status=challenge.retest?.passedAt?'completed':challenge.retest?'started':
    Date.now()>=Date.parse(dueAt)?'available':'scheduled';
  return {status,dueAt,challengePassedAt:challenge.passedAt,passedAt:challenge.retest?.passedAt};
}

export function challengeView(state, assignments) {
  if (!state) return null;
  const last = state.attempts.at(-1);
  const current = last && isDeepStrictEqual(last.form, state.draft.form) &&
    (last.code === undefined || last.code === state.draft.code);
  const retest = state.retest;
  const lastRetest = retest?.attempts.at(-1);
  const followup=retest?.followup;
  const lastFollowup=followup?.attempts.at(-1);
  return { startedAt: state.startedAt, passedAt: state.passedAt, draft: state.draft,
    hasCounterexample: Boolean(state.counterexample), result: current ? last.status : null,
    location: current ? last.location : undefined,
    retest: state.passedAt ? {
      title:clubChallenge.retest.title, dueAt:retestDue(state), available:Date.now()>=Date.parse(retestDue(state)),
      ...(retest ? {
        brief:clubChallenge.retest.brief, code:retest.code, passedAt:retest.passedAt, checks:retest.attempts.length,
        result:lastRetest?.code===retest.code ? lastRetest?.status : undefined,
        location:lastRetest?.code===retest.code ? lastRetest?.location : undefined,
        followup:followup?{title:clubChallenge.followup.title,brief:clubChallenge.followup.brief,code:followup.code,
          passedAt:followup.passedAt,checks:followup.attempts.length,
          result:lastFollowup?.code===followup.code?lastFollowup?.status:undefined,
          location:lastFollowup?.code===followup.code?lastFollowup?.location:undefined}:
          clubFollowupReady(assignments)?{title:clubChallenge.followup.title}:undefined
      } : {})
    } : undefined };
}

export async function handleClubChallenge(progress, body, { deliveredSource, run, regressions, assignments }) {
  if (progress.step !== 3) throw new Error('完成社团项目交付后可以进入独立挑战。');
  if (body.action === 'challenge-start') {
    progress.challenge ||= { startedAt: now(), source: await deliveredSource(),
      draft: { form: formDraft(), code: clubChallenge.starter }, attempts: [] };
    return;
  }
  const challenge = progress.challenge;
  if (!challenge) throw new Error('当前没有进行中的独立挑战。');
  const requestId = body.requestId;
  if (requestId !== undefined && (typeof requestId !== 'string' || !uuid.test(requestId))) throw new Error('挑战请求编号无效。');
  const fingerprint = requestId && createHash('sha256').update(JSON.stringify({
    action:body.action, form:body.form ? formDraft(body.form) : null, code:body.code
  })).digest('hex');
  if (body.action.startsWith('challenge-retest-')) {
    if (!challenge.passedAt || Date.now()<Date.parse(retestDue(challenge))) throw new Error('首次挑战通过七天后开放复测。');
    const isFollowup=body.action.startsWith('challenge-retest-followup-');
    const action=body.action.split('-').at(-1);
    if (!isFollowup&&action==='start') {
      challenge.retest ||= { startedAt:now(), code:clubChallenge.retest.starter, attempts:[] };
      return;
    }
    const retest = challenge.retest;
    if (!retest) throw new Error('请先开始延迟复测。');
    if (isFollowup&&action==='start') {
      if (!retest.followup&&!clubFollowupReady(assignments)) throw new Error('先完成已安排的补练与教师追问。');
      retest.followup||={startedAt:now(),code:clubChallenge.followup.starter,attempts:[]};
      return;
    }
    const phase=isFollowup?retest.followup:retest;
    if (!phase) throw new Error('请先开始复查。');
    const existing = requestId && phase.attempts.find(attempt=>attempt.requestId===requestId);
    if (existing) {
      if (existing.fingerprint!==fingerprint) throw new Error('同一复测请求的内容不能更改。');
      return;
    }
    if (phase.passedAt) throw new Error('本项已通过。');
    const code = body.code ?? phase.code;
    if (typeof code!=='string' || code.length>16000) throw new Error('复测代码不能超过 16000 字符。');
    if (Object.hasOwn(body,'baseCode') && code!==phase.code && body.baseCode!==phase.code) {
      throw new Error('复测代码已在别处修改。请刷新后比较两份草稿。');
    }
    if (action==='check') {
      const result = await run(code,isFollowup?'promoteLimited':'promoteEligible',isFollowup?followupCases:retestCases);
      const issue = executionIssue(result);
      const attempt = { id:randomUUID(),at:now(), code, status:issue || (result.passed?'passed':'variant-failed'),
        location:issue ? editorLocation(result,code) : undefined, ...(requestId?{requestId,fingerprint}:{}) };
      if (!isFollowup&&!issue&&!result.passed) attempt.failedSkills=[...new Set(result.checks.filter(c=>!c.passed).flatMap(c=>c.skillKeys||[]))];
      phase.attempts.push(attempt);
      if (attempt.status==='passed') phase.passedAt=attempt.at;
    }
    phase.code=code;
    return;
  }
  const existing = requestId && challenge.attempts.find(attempt => attempt.requestId === requestId);
  if (existing) {
    if (existing.fingerprint !== fingerprint) throw new Error('同一挑战请求的内容不能更改。');
    return;
  }
  if (challenge.passedAt) throw new Error('当前没有进行中的独立挑战。');
  const form = body.form ? formDraft(body.form) : challenge.draft.form;
  const code = body.code ?? challenge.draft.code;
  if (typeof code !== 'string' || code.length > 16000) throw new Error('挑战代码不能超过 16000 字符。');
  if (body.baseForm && !isDeepStrictEqual(form, challenge.draft.form) &&
      !isDeepStrictEqual(formDraft(body.baseForm), challenge.draft.form)) {
    throw new Error('挑战反例已在别处修改。请刷新后比较两份草稿。');
  }
  if (Object.hasOwn(body, 'baseCode') && code !== challenge.draft.code && body.baseCode !== challenge.draft.code) {
    throw new Error('挑战代码已在别处修改。请刷新后比较两份草稿。');
  }
  if (!isDeepStrictEqual(form, challenge.draft.form)) delete challenge.counterexample;
  challenge.draft = { form, code };
  if (body.action === 'challenge-save') return;
  const attempt = { at: now(), action: body.action, form, ...(requestId ? { requestId, fingerprint } : {}) };
  if (body.action === 'challenge-counterexample') {
    const result = counterexample(form);
    attempt.status = result.status;
    if (result.test) {
      const baseline = await run(clubChallenge.starter, 'cancelWaiting', [result.test]);
      const observed = baseline.checks[0];
      if (observed?.passed === false && !observed.error && !baseline.error) {
        challenge.counterexample = result.test;
        attempt.baselineActual = observed.actual;
      } else {
        attempt.status = 'baseline-unverified';
      }
    }
  } else if (body.action === 'challenge-check') {
    if (!challenge.counterexample) throw new Error('请先确认能暴露初始缺陷的反例。');
    const source = challenge.source + '\n' + code;
    const variant = await run(source, 'cancelWaiting', [...checks, challenge.counterexample], 32001);
    const variantIssue = executionIssue(variant);
    const original = variantIssue ? null : await regressions(source);
    attempt.code = code;
    attempt.variantPassed = variant.passed;
    attempt.regressionsPassed = original?.passed ?? null;
    attempt.status = variantIssue || executionIssue(original) ||
      (variant.passed && original.passed ? 'passed' : !variant.passed ? 'variant-failed' : 'regression-failed');
    attempt.location = editorLocation(variantIssue ? variant : original, code, challenge.source.split('\n').length);
    if (attempt.status === 'passed') challenge.passedAt = attempt.at;
  }
  challenge.attempts.push(attempt);
}
