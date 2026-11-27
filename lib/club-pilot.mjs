import { randomUUID } from 'node:crypto';

const blockers = ['unobserved', 'none', 'read-output', 'boundary', 'transition', 'requirements', 'counterexample', 'implementation', 'regression', 'git'];
const secondStates = ['unobserved', 'independent', 'assisted', 'not-entered'];
const helpKinds = ['unobserved', 'none', 'teacher', 'platform', 'ai', 'external'];
const transferStates = ['unobserved', 'independent', 'assisted', 'incomplete'];

export function recordClubPilot(state, body) {
  if (!blockers.includes(body.blocker) || !secondStates.includes(body.second) ||
      !helpKinds.includes(body.help) || !transferStates.includes(body.transfer)) {
    throw new Error('请选择有效的卡点、第二关接续、帮助方式与变式表现。');
  }
  const note = String(body.note ?? '').trim();
  if (note.length > 2000) throw new Error('现场备注不能超过 2000 字符。');
  if ([body.blocker, body.second, body.help, body.transfer].every(value => value === 'unobserved') && !note) {
    throw new Error('请至少填写一项现场观察。');
  }
  const observation = { id: randomUUID(), at: new Date().toISOString(), blocker: body.blocker,
    second: body.second, help: body.help, transfer: body.transfer, note };
  (state.clubPilot ||= []).push(observation);
  return observation;
}

function elapsed(start, end) {
  const seconds = Math.round((Date.parse(end) - Date.parse(start)) / 1000);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

export function clubPilotSummary(state) {
  const project = state?.clubProject;
  const challenge = project?.challenge;
  const attempts = challenge?.attempts || [];
  return {
    firstFixSeconds: elapsed(project?.startedAt, project?.signupPassedAt),
    secondEnteredAt: project?.secondStartedAt ?? null,
    delivered: Boolean(project?.deliveredAt || project?.step === 3),
    hints: Object.values(project?.hints || {}).reduce((sum, count) => sum + count, 0),
    challenge: {
      state: challenge?.passedAt ? 'passed' : challenge ? 'started' : 'not-started',
      checks: attempts.filter(attempt => attempt.action === 'challenge-check').length
    },
    observations: state?.clubPilot || []
  };
}
