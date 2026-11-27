import { apiFetch, session } from './account-api.js';
import { pendingRequest } from './pending-request.js';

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
const challengeResults = {
  'variant-failed':'新规则未通过', 'regression-failed':'原回归未通过',
  'syntax-error':'语法错误，未执行', 'code-error':'代码执行错误',
  timeout:'执行超时，结果未判定', 'execution-unavailable':'检查未完成，结果未判定'
};
const readiness = {fresh:'未打开项目', opened:'已打开项目，尚未首次修好',
  fixed:'已有首次修好记录', delivered:'已交付项目'};
const timelineLabels = {opened:'打开项目', 'first-run':'首次运行报名检查', 'first-fix':'首次修好报名',
  'second-entered':'进入第二关', counterexample:'保留有效反例', delivered:'项目交付',
  'challenge-passed':'独立挑战通过', 'retest-passed':'延迟复测通过', observation:'教师现场备注'};

export const clubPilotMarkup = () => `<div class="intro"><div><h1>社团项目试教复盘</h1>
  <p>系统记录项目进度和检查结果。是否独立完成、卡在哪里、用了什么帮助，由教师现场记录。</p></div></div>
  <div id="club-pilot-root" aria-live="polite">正在读取试教复盘…</div>`;

function learnerMarkup(row) {
  const challenge = row.challenge.state === 'passed' ? '检查通过' : row.challenge.state === 'started' ? '进行中' : '尚未开始';
  const retest = row.retest.state === 'passed' ? '检查通过' : row.retest.state === 'started' ? '进行中' : '本范围内暂无记录';
  return `<article class="panel below-body club-body">
    <h2>${escape(row.name)}</h2>
    <dl class="club-roster">
      <div><dt>首次修好</dt><dd>${elapsed(row.firstFixSeconds)}</dd></div>
      <div><dt>第二关已进入</dt><dd>${row.secondEnteredAt ? '有系统记录' : '暂无记录'}</dd></div>
      <div><dt>独立挑战</dt><dd>${challenge} · ${row.challenge.checks} 次验收
        ${challengeResults[row.challenge.lastResult] ? '<br>' + challengeResults[row.challenge.lastResult] : ''}</dd></div>
    </dl>
    <p class="muted">${row.delivered ? '已交付' : '未交付'} · 训练中看过 ${row.hints} 条提示。系统耗时包含停留与离开。</p>
    <p>延迟复测 · ${retest} · ${row.retest.checks} 次验收</p>
    ${row.timeline.length ? `<details><summary>操作时间线</summary><ol>${row.timeline.map(entry =>
      `<li><time datetime="${escape(entry.at)}">${escape(new Date(entry.at).toLocaleString('zh-CN'))}</time>
        · ${entry.kind==='hint'?escape('第 '+(entry.step+1)+' 关查看'+entry.level):timelineLabels[entry.kind]}
        ${entry.note ? ' · '+escape(entry.note) : ''}</li>`).join('')}</ol></details>` : ''}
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
  let report, disposed = false, saving = false;
  const pending = new Map();
  const observationReceipt = pendingRequest('devlabs-observation-receipt:'+(session.principal?.id||'local'));
  function draw(selected = session.learnerId) {
    const {learners,sessions,availableLearners,unboundLearners}=report;
    const current=report.selected;
    const totals = new Map();
    for (const row of learners) {
      const blocker = latest(row, 'blocker');
      if (!['none', 'unobserved'].includes(blocker)) totals.set(blocker, (totals.get(blocker) || 0) + 1);
    }
    const repeat = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    root.innerHTML = `<section class="panel below-body club-body"><h2>试教场次</h2>
      <label class="field-label">查看记录<select id="club-pilot-session" class="text-field"><option value="">未分场记录</option>
        ${sessions.slice().reverse().map(item=>`<option value="${escape(item.id)}" ${item.id===current?.id?'selected':''}>${escape(item.title)}${item.endedAt?'（已结束）':''}</option>`).join('')}</select></label>
      ${current ? `<p class="muted">开始于 ${escape(new Date(current.startedAt).toLocaleString('zh-CN'))}
        · ${current.endedAt ? '结束于 '+escape(new Date(current.endedAt).toLocaleString('zh-CN')) : '进行中'}</p>` : ''}
      ${current && !current.endedAt ? '<button type="button" id="club-pilot-close">结束本场</button>' : ''}
      <details><summary>试教开场检查</summary>
        ${unboundLearners.length ? `<p>等待确认绑定：${unboundLearners.map(row=>escape(row.name)).join('、')}</p>` : ''}
        ${availableLearners.length ? `<form id="club-pilot-create" class="club-fields">
        <label class="field-label">场次名称<input name="title" class="text-field" required maxlength="80"></label>
        <fieldset class="club-fields"><legend>选择本场学员（最多 3 人）</legend>
          <p class="muted">要测首次修好耗时，请选尚未打开项目的学员。</p>
          ${availableLearners.map(row=>`<label><input type="checkbox" name="learners" value="${escape(row.id)}"
            ${row.activeSession?'disabled':availableLearners.length===1?'checked':''}>
            ${escape(row.name)} · ${readiness[row.readiness]}${row.activeSession?' · 进行中场次 '+escape(row.activeSession):''}</label>`).join('')}</fieldset>
        <button class="primary">创建场次</button></form>` : '<p>暂无已绑定学员。</p>'}</details>
      <p id="club-pilot-operation" role="status"></p><div id="club-pilot-receipt"></div></section>
      <section class="panel below-body club-body">
      <h2>${current?'本场卡点':'未分场卡点'}</h2><p>${repeat.length ? repeat.map(([key, count]) => labels.blocker[key] + '（' + count + ' 人）').join(' · ') : '暂无已记录的共同卡点。'}</p></section>
      ${learners.map(learnerMarkup).join('')}
      ${learners.length && !current?.endedAt ? `<section class="panel below-body club-body"><h2>补记现场观察</h2>
        <form id="club-pilot-form" class="club-fields">
          <label class="field-label">学员<select name="learner" class="text-field">${learners.map(row =>
            `<option value="${escape(row.id)}" ${row.id === selected ? 'selected' : ''}>${escape(row.name)}</option>`).join('')}</select></label>
          ${select('second', '能否自行进入第二关')}${select('blocker', '主要卡点')}
          ${select('help', '实际使用的帮助')}${select('transfer', '独立变式表现')}
          <label class="field-label">现场备注（可记录中途离场或其他中断）<textarea class="text-field" name="note" rows="4" maxlength="2000"></textarea></label>
          <button class="primary">保存现场观察</button><p id="club-pilot-status" role="status"></p>
        </form></section>` : !learners.length ? '<p>暂无可查看的学员记录。</p>' : ''}`;
    root.querySelector('#club-pilot-form')?.addEventListener('submit', save);
    root.querySelector('#club-pilot-session').onchange=event=>load(event.target.value);
    root.querySelector('#club-pilot-create')?.addEventListener('submit', event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      changeSession({action:'create',title:form.get('title'),learners:form.getAll('learners')});
    });
    root.querySelector('#club-pilot-close')?.addEventListener('click',()=>{
      if(confirm('结束后本场只能回看，确定结束吗？'))changeSession({action:'close',sessionId:current.id});
    });
    paintReceipt();
  }
  function paintReceipt() {
    const panel=root.querySelector('#club-pilot-receipt');
    const entry=observationReceipt.current;
    panel.innerHTML=entry ? '<p>有一条现场观察尚未收到回执。</p><div class="actions"><button type="button">重试原记录</button><button type="button">忽略回执</button></div><p role="status"></p>' : '';
    if (!entry) return;
    const [retry,dismiss]=panel.querySelectorAll('button');
    retry.onclick=()=>submitObservation(entry,panel.querySelector('[role=status]'));
    dismiss.onclick=()=>{observationReceipt.set(null);paintReceipt();};
  }
  function requestId(key, payload) {
    const fingerprint=JSON.stringify(payload);
    if(pending.get(key)?.fingerprint!==fingerprint)pending.set(key,{fingerprint,id:crypto.randomUUID()});
    return pending.get(key).id;
  }
  function disable() {
    const controls=[...root.querySelectorAll('button,input,select,textarea')].filter(control=>!control.disabled);
    controls.forEach(control=>control.disabled=true);
    return ()=>controls.forEach(control=>control.disabled=false);
  }
  async function changeSession(body) {
    if(saving)return;
    saving=true;
    const enable=disable();
    try {
      const res=await apiFetch('/api/club-pilot-sessions',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({...body,requestId:requestId('session',body)})});
      const data=await res.json();
      if(!res.ok)throw new Error(data.error);
      if(await load(data.session.id))pending.delete('session');
    } catch(error) {
      if(!disposed)root.querySelector('#club-pilot-operation').textContent=error.message;
    } finally {
      enable();
      saving=false;
    }
  }
  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const { learner, ...observation } = Object.fromEntries(new FormData(form));
    const display=form.querySelector('#club-pilot-status');
    const body={ ...observation, sessionId:report.selected?.id };
    const entry=observationReceipt.current;
    if (entry && (entry.learner!==learner || JSON.stringify(entry.body)!==JSON.stringify(body))) {
      display.textContent='请先重试上一条记录，或忽略它的回执。';
      return;
    }
    await submitObservation(entry || {learner,body,id:crypto.randomUUID()},display);
  }
  async function submitObservation(entry, display) {
    if (saving) return;
    const {learner,body,id}=entry;
    const enable=disable();
    saving = true;
    observationReceipt.set(entry);
    try {
      const res = await apiFetch('/api/club-pilot', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-devlabs-learner': learner },
        body: JSON.stringify({...body,requestId:id})
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status>=400 && res.status<500 && res.status!==409) observationReceipt.set(null);
        throw new Error(data.error);
      }
      observationReceipt.set(null);
      if (disposed) return;
      if (body.sessionId===report.selected?.id) {
        report.learners = report.learners.map(row => row.id === learner ? { ...row,...data } : row);
        draw(learner);
      } else if (!await load(body.sessionId||'')) return;
      (root.querySelector('#club-pilot-status') || root.querySelector('#club-pilot-operation')).textContent = '已保存现场观察。';
    } catch (error) {
      if (!disposed) {
        const inForm=display.id==='club-pilot-status';
        paintReceipt();
        (inForm ? display : root.querySelector('#club-pilot-receipt [role=status]') ||
          root.querySelector('#club-pilot-operation')).textContent=error.message;
      }
    } finally {
      enable();
      saving = false;
    }
  }
  async function load(id) {
    const enable=disable();
    try {
      const res = await apiFetch('/api/club-pilot'+(id?'?sessionId='+encodeURIComponent(id):''));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (disposed) return;
      if(id===undefined && data.sessions.length)return load(data.sessions.at(-1).id);
      report = data;
      draw();
      return true;
    } catch (error) {
      if (disposed) return;
      if(report) {
        root.querySelector('#club-pilot-operation').textContent=error.message;
        root.querySelector('#club-pilot-session').value=report.selected?.id||'';
        return false;
      }
      root.innerHTML = `<p role="alert">${escape(error.message)}</p><button>重新读取</button>`;
      root.querySelector('button').onclick = ()=>load();
      return false;
    } finally {
      enable();
    }
  }
  load(observationReceipt.current ? observationReceipt.current.body.sessionId||'' : undefined);
  return {
    async beforeLeave() { if (saving) throw new Error('现场观察正在保存，请稍后切换。'); },
    dispose() { disposed = true; }
  };
}
