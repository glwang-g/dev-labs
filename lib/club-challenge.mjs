import { isDeepStrictEqual } from 'node:util';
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

export function challengeView(state) {
  if (!state) return null;
  const last = state.attempts.at(-1);
  const current = last && isDeepStrictEqual(last.form, state.draft.form) &&
    (last.code === undefined || last.code === state.draft.code);
  return { startedAt: state.startedAt, passedAt: state.passedAt, draft: state.draft,
    hasCounterexample: Boolean(state.counterexample), result: current ? last.status : null };
}

export async function handleClubChallenge(progress, body, { deliveredSource, run, regressions }) {
  if (progress.step !== 3) throw new Error('完成社团项目交付后可以进入独立挑战。');
  if (body.action === 'challenge-start') {
    progress.challenge ||= { startedAt: now(), source: await deliveredSource(),
      draft: { form: formDraft(), code: clubChallenge.starter }, attempts: [] };
    return;
  }
  const challenge = progress.challenge;
  if (!challenge || challenge.passedAt) throw new Error('当前没有进行中的独立挑战。');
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
  const attempt = { at: now(), action: body.action, form };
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
    const variant = await run(source, 'cancelWaiting', [...checks, challenge.counterexample]);
    const original = await regressions(source);
    attempt.code = code;
    attempt.variantPassed = variant.passed;
    attempt.regressionsPassed = original.passed;
    attempt.status = variant.passed && original.passed ? 'passed' : !variant.passed ? 'variant-failed' : 'regression-failed';
    if (attempt.status === 'passed') challenge.passedAt = attempt.at;
  }
  challenge.attempts.push(attempt);
}
