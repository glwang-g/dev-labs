import { apiFetch, session } from './account-api.js';
import { pendingRequest } from './pending-request.js';
import {bindLineReview} from './line-review.js';
import {bindInventoryDeliveryReview} from './inventory-delivery-review.js';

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
  'challenge-passed':'独立挑战通过', 'retest-passed':'延迟复测通过', observation:'教师现场备注',
  pause:'暂停', resume:'恢复', intervention:'教师介入'};
const baselineLabels={functions:'函数',arrays:'数组',tests:'测试',git:'Git'};
const scheduleLabels={scheduled:'待开放',available:'已开放',started:'进行中',completed:'已完成'};
const retestSkills={capacity:'补位容量',order:'候补顺序与资格'};
const nextChanges={'signup-hint':'报名边界提示','counterexample-task':'反例任务说明',
  'handoff-task':'第二关入口','delivery-instructions':'Git 交付说明'};
const practiceStatus={assigned:'待开始',working:'补练中','awaiting-review':'待教师追问',completed:'已复核'};
const practiceNames={boundary:'边界调试',counterexample:'反例设计'};
const date=iso=>new Date(iso).toLocaleString('zh-CN');

function inventoryRetestStatus(review) {
  if (review?.automatic) return '网页复测已交付';
  const last=review?.reviews.at(-1);
  if (last) return last.report.passed?'已登记通过':'已登记待改进';
  if (!review?.inventory?.dueAt) return '暂无排期依据';
  return review.inventory.due?'已到复测日，待登记':'待开放';
}

function downloadSummary(current, learners) {
  const total=current.learners.length;
  const count=predicate=>learners.filter(predicate).length+'/'+total;
  const lines=['# 社团项目试教摘要','',
    '可查看的学员 '+learners.length+'/'+total,
    '独立进入第二关 '+count(row=>latest(row,'second')==='independent'),
    '完成 Git 交付 '+count(row=>row.delivered),
    '独立挑战检查通过 '+count(row=>row.challenge.state==='passed'),
    '延迟复测已完成（含跨场次） '+count(row=>row.retestSchedule?.status==='completed'),
    '库存项目已交付（跨场次） '+count(row=>row.projectReview?.inventory),
    '库存复测到期（跨场次） '+count(row=>row.projectReview?.inventory?.due),
    '网页库存复测已交付（跨场次） '+count(row=>row.projectReview?.automatic),
    '库存复测已登记（跨场次） '+count(row=>row.projectReview?.reviews.length),
    '下一轮优先调整 '+(nextChanges[current.nextChange]||'未选择'),'',
    '| 编号 | 已完成环节 | 主要卡点 | 实际帮助 | 社团复测 | 库存复测 |','| --- | --- | --- | --- | --- | --- |'];
  for (const row of learners) {
    const steps=[row.firstFixSeconds!==null?'报名修好':'',row.secondEnteredAt?'进入第二关':'',row.delivered?'Git 交付':'',
      row.challenge.state==='passed'?'独立挑战通过':''].filter(Boolean);
    const number=String(current.learners.indexOf(row.id)+1).padStart(2,'0');
    lines.push('| '+[number,steps.join('、')||'暂无记录',labels.blocker[latest(row,'blocker')],
      labels.help[latest(row,'help')],scheduleLabels[row.retestSchedule?.status]||'暂无记录',
      inventoryRetestStatus(row.projectReview)].join(' | ')+' |');
  }
  const url=URL.createObjectURL(new Blob([lines.join('\n')+'\n'],{type:'text/markdown;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url; link.download='devlabs-pilot-summary.md'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export const clubPilotMarkup = () => `<div class="intro"><div><h1>社团项目试教复盘</h1>
  <p>系统记录项目进度和检查结果。是否独立完成、卡在哪里、用了什么帮助，由教师现场记录。</p></div></div>
  <div id="club-pilot-root" aria-live="polite">正在读取试教复盘…</div>`;

function observationMarkup(item,row) {
  const assignment=row.linkedPractice.find(entry=>entry.pilotObservationId===item.id);
  const reviewLink=assignment&&session.enabled? `<a href="/?learner=${encodeURIComponent(row.id)}&view=teaching&unit=${encodeURIComponent(assignment.unitId)}">查看补练与追问</a>`:'';
  return `<div><p>${escape(date(item.at))} · ${item.kind==='intervention'?'教师介入':
    [labels.second[item.second],labels.help[item.help],labels.transfer[item.transfer]].join(' · ')}
    · ${labels.blocker[item.blocker] || '未观察'}${item.note?'<br>'+escape(item.note):''}</p>
    ${assignment ? `<p>${escape(assignment.concept)} · ${practiceStatus[assignment.status]} ${reviewLink}${!session.enabled?`<button data-teaching-unit="${escape(assignment.unitId)}">查看补练与追问</button>`:''}</p>` :
      Object.hasOwn(practiceNames,item.blocker)?`<button data-assign-observation="${escape(item.id)}">安排${practiceNames[item.blocker]}补练</button>`:''}</div>`;
}

function fieldPanel(row) {
  return `<details data-pilot-detail="field"><summary>基线与现场动作</summary>
    <form data-pilot-baseline class="club-fields">
      ${Object.entries(baselineLabels).map(([key,label])=>`<label class="field-label">${label}<select class="text-field" name="${key}">
        ${Object.entries({'':'未记录',yes:'接触过',no:'未接触'}).map(([value,text])=>`<option value="${value}" ${row.baseline?.[key]===value?'selected':''}>${text}</option>`).join('')}
        </select></label>`).join('')}
      <button>保存基线</button>
    </form>
    <div class="actions"><button data-pilot-clock="${row.interruptions.paused?'resume':'pause'}">${row.interruptions.paused?'恢复':'记录暂停'}</button></div>
    <form data-pilot-intervention class="club-fields">
      <label class="field-label">介入原因<select name="blocker" class="text-field">
        ${Object.entries(labels.blocker).slice(2).map(([value,text])=>`<option value="${value}">${text}</option>`).join('')}
      </select></label><button>记录教师介入</button>
    </form></details>`;
}

function projectReviewMarkup(review) {
  if (!review) return '';
  const {clubCommit,inventory,reviews,automatic,port}=review;
  const commit=value=>value?`<code title="${escape(value)}">${escape(value.slice(0,12))}</code>`:'未交付';
  return `<section class="project-review" aria-label="工程训练记录">
    <h3>工程训练记录 <small>跨场次</small></h3>
    <dl class="club-roster">
      <div><dt>社团交付</dt><dd>${commit(clubCommit)}</dd></div>
      <div><dt>库存交付</dt><dd>${commit(inventory?.commit)}</dd></div>
      <div><dt>库存复测</dt><dd>${inventoryRetestStatus(review)}</dd></div>
    </dl>
    ${port?`<details data-pilot-detail="inventory-port"><summary>查看 JavaScript → Python 迁移交付</summary>
      <p>JavaScript ${commit(port.sourceCommit)} · Python ${commit(port.commit)}</p>
      <p>完成于 ${escape(date(port.completedAt))}</p>
      <ul>${port.checks.map(check=>`<li>${escape(check.title)} · JavaScript 通过 · Python 通过 · 两端一致</li>`).join('')}</ul></details>`:''}
    ${automatic?`<details data-pilot-detail="inventory-automatic"><summary>查看网页复测验收 · ${commit(automatic.commit)}</summary>
      <p>完成于 ${escape(date(automatic.completedAt))}</p>
      <ul>${automatic.checks.map(check=>`<li>${escape(check.label)} · ${check.passed?'通过':'未通过'}</li>`).join('')}</ul>
      ${automatic.revisions?.length?`<label class="field-label">审阅版本<select data-stock-review-select class="text-field">
        <option value="${escape(automatic.commit)}">首次交付 · ${escape(automatic.commit.slice(0,12))}</option>
        ${automatic.revisions.map(({commit},index)=>`<option value="${escape(commit)}">修订 ${index+1} · ${escape(commit.slice(0,12))}</option>`).join('')}
        </select></label>`:''}
      <div class="inventory-delivery-review" data-stock-review data-commit="${escape(automatic.commit)}"></div></details>`:''}
    ${inventory?.dueAt?`<p class="muted">库存交付记录 ${escape(date(inventory.deliveredAt))} · 建议复测时间 ${escape(date(inventory.dueAt))}</p>`:''}
    ${inventory?`<details data-pilot-detail="inventory-retest">
      <summary>登记或查看库存复测（${reviews.length} 条）</summary>
      ${reviews.slice().reverse().map(entry=>`<details class="project-review-entry"><summary>
        ${escape(date(entry.at))} · ${entry.report.passed?'四项检查通过':'有检查未通过'} · ${commit(entry.report.commit)}</summary>
        <ul>${entry.report.checks.map(check=>`<li>${escape(check.label)} · ${check.passed?'通过':'未通过'}</li>`).join('')}</ul>
        <p>现场帮助 · ${labels.help[entry.help]}</p>${entry.note?`<p>追问与观察 · ${escape(entry.note)}</p>`:''}</details>`).join('')}
      <form data-inventory-retest class="club-fields">
        <label class="field-label">复测工具输出的 JSON<textarea class="text-field" rows="4" name="report" maxlength="16000" required></textarea></label>
        ${select('help','现场帮助')}
        <label class="field-label">追问与观察<textarea class="text-field" rows="2" name="note" maxlength="2000"></textarea></label>
        <button>登记复测报告</button>
        <p data-inventory-retest-status role="status"></p>
      </form>
    </details>`:''}
  </section>`;
}

function learnerMarkup(row,current) {
  const challenge = row.challenge.state === 'passed' ? '检查通过' : row.challenge.state === 'started' ? '进行中' : '尚未开始';
  const retest = row.retest.state === 'passed' ? '检查通过' : row.retest.state === 'started' ? '进行中' : '本范围内暂无记录';
  return `<article class="panel below-body club-body" data-pilot-learner="${escape(row.id)}">
    <h2>${escape(row.name)}</h2>
    ${row.guidedPracticeCount?`<p>社团小练习 · 实际运行 ${row.guidedPracticeCount} 次</p>`:''}
    ${current?`<p>设备预检 · ${row.deviceCheck?`已确认 ${row.deviceCheck.https?'HTTPS':'本机连接'} · ${escape(date(row.deviceCheck.at))}`:'已在场次内，等待学员确认设备'} </p>`:''}
    <dl class="club-roster">
      <div><dt>首次修好</dt><dd>${elapsed(row.firstFixSeconds)}</dd></div>
      <div><dt>第二关已进入</dt><dd>${row.secondEnteredAt ? '有系统记录' : '暂无记录'}</dd></div>
      <div><dt>独立挑战</dt><dd>${challenge} · ${row.challenge.checks} 次验收
        ${challengeResults[row.challenge.lastResult] ? '<br>' + challengeResults[row.challenge.lastResult] : ''}</dd></div>
    </dl>
    <p class="muted">${row.delivered ? '已交付' : '未交付'} · 训练中看过 ${row.hints} 条提示。系统耗时包含停留与离开。</p>
    ${projectReviewMarkup(row.projectReview)}
    <p>延迟复测 · ${retest} · ${row.retest.checks} 次验收</p>
    ${row.retestSchedule?`<p>跨场次复测 · 首次挑战通过于 ${escape(date(row.retestSchedule.challengePassedAt))} ·
      ${scheduleLabels[row.retestSchedule.status]} · ${escape(date(row.retestSchedule.passedAt||row.retestSchedule.dueAt))}</p>`:''}
    ${row.retestPractice?`<div class="actions">${row.retestPractice.skills.map(skill=>{
      const state=row.retestPractice.assignments.find(item=>item.skill===skill)?.status;
      return state?`<span>${retestSkills[skill]} · ${practiceStatus[state]}</span>`:
        `<button data-retest-practice="${escape(skill)}" data-attempt="${escape(row.retestPractice.attemptId)}">安排${retestSkills[skill]}补练</button>`;
    }).join('')}</div>`:''}
    ${row.retestFollowup?`<p>补练后独立复查 · ${row.retestFollowup==='passed'?'已通过':'进行中'}</p>`:''}
    ${row.baseline?`<p>基线 · ${Object.entries(baselineLabels).map(([key,label])=>label+' '+({yes:'接触过',no:'未接触'}[row.baseline[key]]||'未记录')).join(' · ')}</p>`:''}
    ${current?`<p>已记录的中断 ${elapsed(row.interruptions.seconds)}${row.interruptions.paused&&!current.endedAt?'（暂停中）':''} ·
      首次教师介入 ${row.firstIntervention?escape(date(row.firstIntervention)):'暂无记录'}</p>`:''}
    ${current&&!current.endedAt?fieldPanel(row):''}
    ${row.deliveryReview?`<p>交付复查 · ${row.deliveryReview.passed?'通过':'失败'} · ${escape(row.deliveryReview.detail)}</p>`:''}
    ${row.canReviewDelivery?'<button data-pilot-delivery>复查 Git 交付</button>':''}
    ${row.canReviewLines?'<details><summary>交付逐行审阅</summary><div data-line-review></div></details>':''}
    ${row.timeline.length ? `<details data-pilot-detail="timeline"><summary>操作时间线</summary><ol>${row.timeline.map(entry =>
      `<li><time datetime="${escape(entry.at)}">${escape(new Date(entry.at).toLocaleString('zh-CN'))}</time>
        · ${entry.kind==='hint'?escape('第 '+(entry.step+1)+' 关查看'+entry.level):timelineLabels[entry.kind]}
        ${entry.blocker ? ' · '+escape(labels.blocker[entry.blocker]) : ''}
        ${entry.note ? ' · '+escape(entry.note) : ''}</li>`).join('')}</ol></details>` : ''}
    <p>现场记录：${labels.second[latest(row, 'second')]} · 卡点：${labels.blocker[latest(row, 'blocker')]}
    · 帮助：${labels.help[latest(row, 'help')]} · 变式：${labels.transfer[latest(row, 'transfer')]}</p>
    ${row.observations.length ? `<details data-pilot-detail="observations"><summary>现场记录（${row.observations.length} 条）</summary>
      ${row.observations.slice().reverse().map(item=>observationMarkup(item,row)).join('')}</details>` : ''}
  </article>`;
}

export function bindClubPilot({onReview,unscoped=false,focusLearner}={}) {
  const root = document.querySelector('#club-pilot-root');
  let report, disposed = false, saving = false;
  const pending = new Map();
  const observationReceipt = pendingRequest('devlabs-observation-receipt:'+(session.principal?.id||'local'));
  function draw(selected = session.learnerId) {
    const opened=[...root.querySelectorAll('[data-pilot-detail][open]')].map(element=>
      element.closest('[data-pilot-learner]').dataset.pilotLearner+':'+element.dataset.pilotDetail);
    const {learners,sessions,availableLearners,unboundLearners,comparison}=report;
    const current=report.selected;
    const projectCount=predicate=>learners.filter(predicate).length+'/'+(current?.learners.length??learners.length);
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
      ${current ? `<p class="muted">教学版本 ${escape(current.revision||'旧场次未记录')}</p>` : ''}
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
      ${learners.length?`<section class="panel below-body club-body">
        <h2>工程训练进度 <small class="muted">跨场次</small></h2>
        <dl class="club-roster">
          <div><dt>库存已交付</dt><dd>${projectCount(row=>row.projectReview?.inventory)}</dd></div>
          <div><dt>库存复测到期</dt><dd>${projectCount(row=>row.projectReview?.inventory?.due)}</dd></div>
          <div><dt>网页复测已交付</dt><dd>${projectCount(row=>row.projectReview?.automatic)}</dd></div>
          <div><dt>库存复测已登记</dt><dd>${projectCount(row=>row.projectReview?.reviews.length)}</dd></div>
        </dl></section>`:''}
      ${comparison?`<section class="panel below-body club-body"><h2>与上一已结束场次对照</h2>
        <p>${escape(comparison.title)} · 版本 ${escape(comparison.revision||'未记录')} · 可查看 ${comparison.rows.length}/${comparison.members} 人</p>
        <p>自行进入第二关 · 上一场 ${comparison.rows.filter(row=>row.independent).length}/${comparison.members}
          （已观察 ${comparison.rows.filter(row=>row.observed).length} 人） · 本场
          ${learners.filter(row=>latest(row,'second')==='independent').length}/${current.learners.length}
          （已观察 ${learners.filter(row=>latest(row,'second')!=='unobserved').length} 人）</p>
        <p>上一场介入原因 · ${comparison.rows.flatMap(row=>row.interventions).map(key=>labels.blocker[key]).join('、')||'暂无记录'}</p>
        <p>本场介入原因 · ${learners.flatMap(row=>row.timeline.filter(entry=>entry.kind==='intervention')).map(entry=>labels.blocker[entry.blocker]).join('、')||'暂无记录'}</p>
      </section>`:''}
      ${current?`<section class="panel below-body club-body"><h2>试教摘要</h2>
        <form id="club-pilot-next"><label class="field-label">下一轮优先调整<select name="nextChange" class="text-field">
          <option value="">未选择</option>${Object.entries(nextChanges).map(([value,label])=>`<option value="${value}" ${current.nextChange===value?'selected':''}>${label}</option>`).join('')}
        </select></label><button>保存调整项</button></form>
        <button type="button" id="club-pilot-export">下载试教摘要</button></section>`:''}
      ${learners.map(row=>learnerMarkup(row,current)).join('')}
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
    root.querySelector('#club-pilot-next')?.addEventListener('submit',event=>{
      event.preventDefault();
      changeSession({action:'next-change',sessionId:current.id,nextChange:event.currentTarget.elements.nextChange.value});
    });
    root.querySelector('#club-pilot-export')?.addEventListener('click',()=>downloadSummary(current,learners));
    for (const card of root.querySelectorAll('[data-pilot-learner]')) {
      const learner=card.dataset.pilotLearner;
      const codeReview=card.querySelector('[data-line-review]');
      async function reviewRequest(body) {
        const response=await apiFetch('/api/club-pilot',{method:'POST',
          headers:{'content-type':'application/json','x-devlabs-learner':learner},
          body:JSON.stringify({...body,sessionId:current?.id})});
        const data=await response.json();
        if (!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
        return data;
      }
      if (codeReview) bindLineReview(codeReview,reviewRequest,{teacher:true});
      const stockReview=card.querySelector('[data-stock-review]');
      if (stockReview) {
        const select=card.querySelector('[data-stock-review-select]');
        let commit=stockReview.dataset.commit;
        const bind=()=>bindInventoryDeliveryReview(stockReview,reviewRequest,{teacher:true,commit,
          storageKey:(session.principal?.id||'local')+':'+learner});
        let controller=bind();
        if (select) select.onchange=()=>{
          if (controller.busy) {select.value=commit;return;}
          commit=select.value;
          controller=bind();
        };
      }
      for (const detail of card.querySelectorAll('[data-pilot-detail]')) {
        detail.open=opened.includes(learner+':'+detail.dataset.pilotDetail);
      }
      for (const [selector,kind] of [['[data-pilot-baseline]','baseline'],['[data-pilot-intervention]','intervention'],
        ['[data-inventory-retest]','inventory-retest']]) {
        card.querySelector(selector)?.addEventListener('submit',event=>{
          event.preventDefault();
          const form=event.currentTarget;
          submit(learner,{kind,...Object.fromEntries(new FormData(form))},
            form.querySelector('[data-inventory-retest-status]')||root.querySelector('#club-pilot-operation'));
        });
      }
      card.querySelector('[data-pilot-clock]')?.addEventListener('click',event=>
        submit(learner,{kind:event.currentTarget.dataset.pilotClock},root.querySelector('#club-pilot-operation')));
      card.querySelector('[data-pilot-delivery]')?.addEventListener('click',()=>
        submit(learner,{action:'review-delivery'},root.querySelector('#club-pilot-operation')));
      card.querySelectorAll('[data-assign-observation]').forEach(button=>button.onclick=()=>
        submit(learner,{action:'assign-practice',observationId:button.dataset.assignObservation},root.querySelector('#club-pilot-operation')));
      card.querySelectorAll('[data-retest-practice]').forEach(button=>button.onclick=()=>
        submit(learner,{action:'assign-retest-practice',skill:button.dataset.retestPractice,attemptId:button.dataset.attempt},root.querySelector('#club-pilot-operation')));
      card.querySelectorAll('[data-teaching-unit]').forEach(button=>button.onclick=()=>onReview?.(button.dataset.teachingUnit));
    }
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
    await submit(learner,observation,form.querySelector('#club-pilot-status'));
  }
  async function submit(learner,observation,display) {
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
      const target=root.querySelector(body.kind==='inventory-retest'?
        `[data-pilot-learner="${CSS.escape(learner)}"] [data-inventory-retest-status]`:
        !body.kind&&!body.action?'#club-pilot-status':'#club-pilot-operation')||root.querySelector('#club-pilot-operation');
      target.textContent = body.kind==='inventory-retest'?'已登记库存复测报告。':body.action==='review-delivery'?'已完成提交复查。':
        ['assign-practice','assign-retest-practice'].includes(body.action)?'已安排补练。':'已保存现场观察。';
    } catch (error) {
      if (!disposed) {
        const inForm=display.id==='club-pilot-status'||display.hasAttribute('data-inventory-retest-status');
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
      if (focusLearner) {
        const card=[...root.querySelectorAll('[data-pilot-learner]')].find(item=>item.dataset.pilotLearner===focusLearner);
        card?.scrollIntoView({block:'start'});
      }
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
  load(observationReceipt.current ? observationReceipt.current.body.sessionId||'' : unscoped?'':undefined);
  return {
    async beforeLeave() { if (saving) throw new Error('现场观察正在保存，请稍后切换。'); },
    dispose() { disposed = true; }
  };
}
