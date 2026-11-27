import { apiFetch, session } from './account-api.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const labels = {
  blocker: { unobserved: '未观察', none: '无明显卡点', 'read-output': '读懂首次运行输出', boundary: '定位最后一个名额的边界',
    transition: '找到下一关入口', requirements: '理解需求', counterexample: '设计反例', implementation: '编写或修改代码',
    regression: '运行回归', git: '查看差异或提交' },
  second: { unobserved: '未观察', independent: '自行进入', assisted: '协助后进入', 'not-entered': '未进入' },
  help: { unobserved: '未观察', none: '无帮助', teacher: '教师帮助', platform: '平台提示', ai: '外部 AI', external: '其他外部帮助' },
  transfer: { unobserved: '未观察', independent: '独立完成', assisted: '协助后完成', incomplete: '尚未完成' }
};
const select = (key, title) => `<label class="field-label">${title}<select class="text-field" name="${key}">${Object.entries(labels[key]).map(
  ([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>`;
const latest = (row, key) => row.observations.findLast(entry => entry[key] && entry[key] !== 'unobserved')?.[key] || 'unobserved';
const elapsed = seconds => seconds == null ? '暂无记录' : seconds < 60 ? seconds + ' 秒' :
  Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒';

export const clubPilotMarkup = () => `<div class="intro"><div><h1>社团项目试教复盘</h1>
  <p>系统记录项目进度和检查结果。是否独立完成、卡在哪里、用了什么帮助，由教师现场记录。</p></div></div>
  <div id="club-pilot-root" aria-live="polite">正在读取试教复盘…</div>`;

function learnerMarkup(row) {
  const challenge = row.challenge.state === 'passed' ? '检查通过' : row.challenge.state === 'started' ? '进行中' : '尚未开始';
  return `<article class="panel below-body club-body">
    <h2>${escape(row.name)}</h2>
    <dl class="club-roster">
      <div><dt>首次修好</dt><dd>${elapsed(row.firstFixSeconds)}</dd></div>
      <div><dt>第二关已进入</dt><dd>${row.secondEnteredAt ? '有系统记录' : '暂无记录'}</dd></div>
      <div><dt>独立挑战</dt><dd>${challenge} · ${row.challenge.checks} 次验收</dd></div>
    </dl>
    <p class="muted">${row.delivered ? '已交付' : '未交付'} · 训练中看过 ${row.hints} 条提示。系统耗时包含停留与离开。</p>
    <p>现场记录：${labels.second[latest(row, 'second')]} · 卡点：${labels.blocker[latest(row, 'blocker')]}
    · 帮助：${labels.help[latest(row, 'help')]} · 变式：${labels.transfer[latest(row, 'transfer')]}</p>
    ${row.observations.length ? `<details><summary>现场记录（${row.observations.length} 条）</summary>
      ${row.observations.slice().reverse().map(item => `<p>${escape(new Date(item.at).toLocaleString('zh-CN'))} ·
        ${labels.second[item.second]} · ${labels.blocker[item.blocker]} · ${labels.help[item.help]} · ${labels.transfer[item.transfer]}
        ${item.note ? '<br>' + escape(item.note) : ''}</p>`).join('')}</details>` : ''}
  </article>`;
}

export function bindClubPilot() {
  const root = document.querySelector('#club-pilot-root');
  let learners, disposed = false, saving = false;
  function draw(selected = session.learnerId) {
    const totals = new Map();
    for (const row of learners) {
      const blocker = latest(row, 'blocker');
      if (!['none', 'unobserved'].includes(blocker)) totals.set(blocker, (totals.get(blocker) || 0) + 1);
    }
    const repeat = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    root.innerHTML = `<section class="panel below-body club-body">
      <h2>本组卡点</h2><p>${repeat.length ? repeat.map(([key, count]) => labels.blocker[key] + '（' + count + ' 人）').join(' · ') : '暂无已记录的共同卡点。'}</p></section>
      ${learners.map(learnerMarkup).join('')}
      ${learners.length ? `<section class="panel below-body club-body"><h2>补记现场观察</h2>
        <form id="club-pilot-form" class="club-fields">
          <label class="field-label">学员<select name="learner" class="text-field">${learners.map(row =>
            `<option value="${escape(row.id)}" ${row.id === selected ? 'selected' : ''}>${escape(row.name)}</option>`).join('')}</select></label>
          ${select('second', '能否自行进入第二关')}${select('blocker', '主要卡点')}
          ${select('help', '实际使用的帮助')}${select('transfer', '独立变式表现')}
          <label class="field-label">现场备注<textarea class="text-field" name="note" rows="4" maxlength="2000"></textarea></label>
          <button class="primary">保存现场观察</button><p id="club-pilot-status" role="status"></p>
        </form></section>` : '<p>账号模式下，确认师生绑定后可查看该学员的试教复盘。</p>'}`;
    root.querySelector('#club-pilot-form')?.addEventListener('submit', save);
  }
  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const { learner, ...observation } = Object.fromEntries(new FormData(form));
    const controls = [...form.elements];
    controls.forEach(control => control.disabled = true);
    saving = true;
    try {
      const res = await apiFetch('/api/club-pilot', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-devlabs-learner': learner },
        body: JSON.stringify(observation)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (disposed) return;
      learners = learners.map(row => row.id === learner ? { ...row, observations: data.observations } : row);
      draw(learner);
      root.querySelector('#club-pilot-status').textContent = '已保存现场观察。';
    } catch (error) {
      if (!disposed) form.querySelector('#club-pilot-status').textContent = error.message;
    } finally {
      controls.forEach(control => control.disabled = false);
      saving = false;
    }
  }
  async function load() {
    try {
      const res = await apiFetch('/api/club-pilot');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (disposed) return;
      learners = data.learners;
      draw();
    } catch (error) {
      if (disposed) return;
      root.innerHTML = `<p role="alert">${escape(error.message)}</p><button>重新读取</button>`;
      root.querySelector('button').onclick = load;
    }
  }
  load();
  return {
    async beforeLeave() { if (saving) throw new Error('现场观察正在保存，请稍后切换。'); },
    dispose() { disposed = true; }
  };
}
