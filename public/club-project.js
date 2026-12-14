import { bindCodeEditor } from './code-editor.js';
import { pendingRequest } from './pending-request.js';
import {bindLineReview} from './line-review.js';
import {bindGuidedPractice,guidedPracticeMarkup} from './guided-practice.js';
import {session} from './account-api.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

const regressionProblems = {
  missing: '仓库中缺少 regression.json。',
  changed: '仓库中的 regression.json 与第二关确认的反例不同。',
  invalid: '仓库中的 regression.json 不是有效的 JSON。'
};

function activityMarkup(activity) {
  if (!activity || !Array.isArray(activity.confirmed) || !Array.isArray(activity.waiting)) {
    return '<p>程序没有返回可显示的报名名单，请检查运行结果。</p>';
  }
  return `<dl class="club-roster" tabindex="-1">
    <div><dt>剩余名额</dt><dd>${esc(activity.capacity - activity.confirmed.length)}</dd></div>
    <div><dt>正式名单</dt><dd>${esc(activity.confirmed.join('、') || '空')}</dd></div>
    <div><dt>候补名单</dt><dd>${esc(activity.waiting.join('、') || '空')}</dd></div>
  </dl>`;
}

const field = (name, label, values, placeholder = '', limit = 450) =>
  `<label><span class="field-label">${label}</span><input class="text-field" name="${name}" value="${esc(values?.[name])}" placeholder="${esc(placeholder)}" maxlength="${limit}"></label>`;

function resultMarkup(result) {
  if (!result) return '';
  return `<div id="club-check-result" class="callout ${result.passed ? '' : 'amber'}"><strong>${result.passed ? '检查通过' : '还有检查未通过'}</strong>
    ${result.error ? `<p>${esc(result.error)}</p>` : ''}
    <ul>${result.checks.map(check => `<li>${check.passed ? '通过' : '未通过'} · ${esc(check.name)}
      ${!check.passed ? `<details><summary>查看预期和实际</summary><pre>${esc(JSON.stringify({输入:check.input,预期:check.expected,实际:check.actual,错误:check.error},null,2))}</pre></details>` : ''}</li>`).join('')}</ul></div>`;
}

const challengeStatus = {
  'invalid-input': '名单需要使用不重复的人名，且取消者必须在候补名单中。',
  'wrong-expectation': '这个预期结果与需求不一致。',
  'baseline-unverified': '这次未能验证反例，请重新提交。',
  'syntax-error': '代码有语法错误，检查未开始。请修正代码后重试。',
  timeout: '执行超时，检查未完成。请核对循环或等待条件后重试。',
  'code-error': '代码执行遇到错误，检查未完成。请修正后重试。',
  'execution-unavailable': '本次检查未能完成，请重试。未判定新规则对错。',
  accepted: '反例已确认。现在可以修改代码。',
  'variant-failed': '新规则或自建反例尚未通过。可以修改后重新提交。',
  'regression-failed': '新规则通过，原有报名与取消回归未全部通过。'
};

function challengeResult(result, location) {
  if (!result) return '';
  return `<div id="club-challenge-result" role="status"><p>${esc(challengeStatus[result])}</p>
    ${location ? `<button type="button" id="club-error-line">定位到第 ${location.line} 行${location.approximate?'附近':''}</button>` : ''}</div>`;
}

function retestMarkup(retest,{followup=false,readOnly=false}={}) {
  const action=followup?'challenge-retest-followup':'challenge-retest';
  const title = `<h3 id="${followup?'club-followup':'club-retest'}">${esc(retest.title)}</h3>`;
  if (readOnly || retest.passedAt) return `${title}<p class="${retest.passedAt?'passed':'muted'}">${retest.passedAt?'复测通过':'原复测记录'} · ${retest.checks} 次验收</p>
    <details><summary>回看复测代码</summary><pre class="terminal">${esc(retest.code)}</pre></details>`;
  if (retest.code === undefined) return title + (retest.available || followup
    ? `<button data-club-action="${action}-start">${followup?'开始补练后复查':'开始延迟复测'}</button>`
    : `<p>开放时间 ${esc(new Date(retest.dueAt).toLocaleString('zh-CN'))}</p>`);
  return `${title}<p>${esc(retest.brief)}</p>
    <label class="field-label">复测代码<textarea class="text-field" id="club-code" rows="9" spellcheck="false">${esc(retest.code)}</textarea></label>
    <button class="primary" data-club-action="${action}-check">验收${followup?'复查':'复测'}</button>
    ${challengeResult(retest.result,retest.location)}`;
}

function editingFollowup(challenge) {
  return challenge?.retest?.followup?.code!==undefined && !challenge.retest.followup.passedAt;
}

function editingRetest(challenge) {
  return challenge?.retest?.code!==undefined && !challenge.retest.passedAt;
}

function challengeMarkup(challenge) {
  const title = '<h3 id="club-challenge">独立挑战：候补者主动取消</h3>';
  if (!challenge) return `${title}<p>先写反例，再修改规则并运行新旧回归。</p><button data-club-action="challenge-start">开始独立挑战</button>`;
  if (challenge.passedAt) return `${title}<p class="passed">学员反例、新规则和原项目回归均通过。</p>
    <details><summary>回看挑战代码</summary><pre class="terminal">${esc(challenge.draft.code)}</pre></details>
    ${challenge.retest ? retestMarkup(challenge.retest,{readOnly:editingFollowup(challenge)}) : ''}
    ${challenge.retest?.followup ? retestMarkup(challenge.retest.followup,{followup:true}) : ''}`;
  const { form, code } = challenge.draft;
  return `${title}<p>实现 <code>cancelWaiting(activity, name)</code>，返回更新后的活动对象。
    从候补名单中移除该成员，保留其他候补者的相对顺序、正式名单及容量。名字不在候补名单时，返回与原活动内容相同的对象。</p>
    <fieldset class="club-fields"><legend>先写出旧实现会失败的反例</legend>
      <p class="muted">反例活动的容量为 3。姓名用逗号隔开，空名单留空。</p>
      ${field('confirmed','取消前正式名单',form)}
      ${field('waiting','取消前候补名单',form)}
      ${field('cancelName','谁取消候补',form)}
      ${field('expectedConfirmed','预期正式名单',form)}
      ${field('expectedWaiting','预期候补名单',form)}
      <button data-club-action="challenge-counterexample">确认反例</button>
    </fieldset>
    ${challenge.hasCounterexample ? `<label class="field-label">挑战代码
      <textarea class="text-field" id="club-code" rows="9" spellcheck="false">${esc(code)}</textarea></label>
      <button class="primary" data-club-action="challenge-check">运行新旧回归</button>` : ''}
    ${challengeResult(challenge.result,challenge.location)}`;
}

function trialMarkup(trial) {
  if (!trial) return '';
  if (trial.inputError) return `<div id="club-trial-result" class="callout amber">${esc(trial.inputError)}</div>`;
  const message = !trial.expectedValid ? '预期名单与规则不一致，请核对候补顺序。'
    : !trial.retained ? '这个输入没有暴露原来的问题。试着加入候补者。'
    : trial.passed ? '反例已保存。当前代码已通过这组输入。' : '反例已保存。请修复后再验证。';
  return `<div id="club-trial-result" class="callout"><strong>${message}</strong>
    <p>你的预期</p>${activityMarkup(trial.expected)}
    <p>初始代码</p>${activityMarkup(trial.baseline)}
    <p>当前代码</p>${activityMarkup(trial.current)}
    ${trial.error ? `<p>${esc(trial.error)}</p>` : ''}</div>`;
}

const hints = [
  ['先比较“剩余名额”和名单。小林报名后，正式人数会是多少？',
   '报名后人数恰好等于上限仍然合法。检查 signUp 里有没有把等于排除。'],
  ['先复现。让正式名单有人取消，并在候补里放两个人。谁应该转正？谁应该留下？',
   '先比较取消前后的正式人数，确认确实有人退出。然后取候补的第一项，分别更新两个名单。']
];

function hintMarkup(step, level) {
  const available = hints[step];
  return `<div class="club-hints">${available.slice(0, level).map(text => `<p>${text}</p>`).join('')}
    ${level < available.length ? `<button data-club-action="hint">${level ? '再看一个提示' : '卡住了？看一个提示'}</button>` : ''}</div>`;
}

function deliveryMarkup(project) {
  const demo=project.deliveryDemo;
  const after=demo?.after??project.result?.checks?.find(check=>check.name==='最后一个名额'&&check.passed)?.actual;
  const checks=project.result?.checks?.filter(check=>check.passed)||[];
  return `<section class="club-delivery" aria-labelledby="club-delivery-title">
    <h2 id="club-delivery-title">项目改动已交付</h2>
    ${after?`<p>当活动还剩一个名额时，小林报名会进入正式名单。</p>
      <div class="club-delivery-comparison">${demo?.before?`<div><h3>初始版本的实际输出</h3>${activityMarkup(demo.before)}</div>`:''}
      <div><h3>交付版本的实际输出</h3>${activityMarkup(after)}</div></div>`:''}
    ${project.deliveryDraft?.summary?`<p><strong>你的改动说明</strong> ${esc(project.deliveryDraft.summary)}</p>`:''}
    ${checks.length?`<p class="passed">✓ ${checks.length} 项回归与交付检查通过</p>`:''}
    <p>Git 提交 <code>${esc(project.commit)}</code></p>
    <details><summary>复查这个版本</summary>
      ${project.deliveryDraft?.reproduction?`<p class="club-reproduction">${esc(project.deliveryDraft.reproduction)}</p>`:''}
      <p>在练习仓库运行 <code>node check.cjs</code>，查看报名、递补和自建反例的检查结果。</p>
      <p>用 <code>git show --stat ${esc(project.commit)}</code> 查看这次提交涉及的文件。</p>
      <p class="path">${esc(project.directory)}</p>
      ${checks.length?`<ul>${checks.map(check=>`<li>${esc(check.name)}</li>`).join('')}</ul>`:''}
    </details>
    ${project.challenge?.passedAt?(session.trial?'':'<button data-workspace-route>继续 JavaScript 学习路线</button>'):
      '<p><a href="#club-challenge">下一步：独立验证候补者取消的规则 ↓</a></p>'}
  </section>`;
}

function markup(project) {
  const { step, tasks, code, form, result } = project;
  const firstPreview = step === 0 && !project.signupPreviewed && !result &&
    !project.observations?.some(entry => entry.action === 'signup');
  return `<div class="intro"><div><h1>社团活动报名与候补</h1><p>接手一个已经能运行的报名工具，把本次修改交给下一位同学。</p></div></div>
    <ol class="club-steps" aria-label="项目进度">${tasks.map((title,i) =>
      `<li class="${i < step ? 'done' : i === step ? 'active' : ''}" ${i===step ? 'aria-current="step"' : ''}>${esc(title)}<small>${i < step ? '已完成' : i===step ? '进行中' : '待开始'}</small></li>`).join('')}</ol>
    <section class="panel"><div class="below-body club-body">
    ${step === 3 ? `${deliveryMarkup(project)}
      ${project.challenge && (!project.challenge.passedAt || editingRetest(project.challenge) ||
        editingFollowup(project.challenge)) ? draftStatusMarkup : ''}
      ${challengeMarkup(project.challenge)}
      <details><summary>交付审阅与修订</summary><div data-line-review></div></details>`
    : `<h2 tabindex="-1" id="club-task-title">${esc(tasks[step])}</h2>
      ${draftStatusMarkup}
      ${step === 0 ? `<p>活动上限 2 人，已有阿青报名。小林应该能报上最后一个名额。</p>
        ${activityMarkup(project.preview)}<p id="club-preview-status" class="muted">${result ? '这是上次检查时“小林报名”的实际输出。' : '这是小林报名之前的名单。'}</p>
        ${firstPreview ? '<button data-club-action="signup" data-club-preview class="primary">试一次：小林报名</button>' : ''}`
      : step === 1 ? `<p>正式名单有人取消时，候补队列的第一人转正，其余人保持原顺序。没有候补时只移除取消者。</p>
        <fieldset class="club-fields"><legend>构造一组满员后的取消情景</legend>
          <p class="muted">姓名用逗号隔开。名单为空时留空。</p>
          ${field('confirmed','取消前正式名单',form,'例如：阿青，小林')}
          ${field('waiting','取消前候补名单',form,'例如：小周，小许')}
          ${field('cancelName','谁取消报名',form)}
          ${field('expectedConfirmed','预期正式名单',form)}
          ${field('expectedWaiting','预期候补名单',form)}
          <button data-club-action="trial">试运行反例</button>
        </fieldset>${project.regression ? '<p class="muted">仓库中已有一组反例。只有通过试运行的新反例才会替换它。</p>' : ''}${trialMarkup(project.trial)}`
      : `<p>在同一仓库跑回归、检查改动，并写下别人可以照做的复查步骤。</p>
        ${project.regressionIssue ? `<div class="callout amber">
          <p>${esc(regressionProblems[project.regressionIssue])}</p>
          <button data-club-action="restore-regression">恢复已确认的回归反例</button>
        </div>` : ''}
        ${project.regressionBackup ? `<details><summary>回归文件备份位置</summary><p class="path">${esc(project.regressionBackup)}</p></details>` : ''}
        <div class="actions"><button data-club-action="validate">运行回归检查</button><button data-club-action="diff">查看 Git 差异</button></div>
        ${project.diff !== undefined ? `<pre class="terminal">${esc(project.diff || '没有代码差异。')}</pre>` : ''}
        <div class="club-fields">${field('summary','改了什么',project.deliveryDraft,'',250)}
        <label><span class="field-label">怎么复现与核对</span><textarea rows="4" class="text-field" name="reproduction" maxlength="600">${esc(project.deliveryDraft?.reproduction)}</textarea></label></div>
        <button class="primary" data-club-action="deliver">创建 Git 提交并交付</button>
        <details><summary>本机练习仓库</summary><p class="path">${esc(project.directory)}</p></details>`}
      ${step<2 ? `<div class="editor-toolbar"><strong>signup.cjs</strong></div>
        <div><textarea class="text-field" rows="14" id="club-code" aria-label="编辑报名规则" spellcheck="false">${esc(code)}</textarea></div>
        ${hintMarkup(step, project.hints?.[step] || 0)}
        ${step===0?guidedPracticeMarkup('signup-capacity','读懂报名结果'):
          guidedPracticeMarkup('cancel-counterexample','写出能发现错误的反例')}
        ${project.canExplainCheck?`<div class="actions"><button data-club-action="help-read">帮我读结果</button>
          ${(project.hints?.[step]||0)<2?'<button data-club-action="hint">给我一个提示</button>':''}</div>`:''}
        ${project.readHelp?`<p class="callout" role="status">${esc(project.readHelp.message)}</p>`:''}
        <div class="actions">${firstPreview ? '' : `<button class="primary" data-club-action="${step===0 ? 'signup' : 'validate'}">${step===0 ? '运行并检查报名' : '运行正式检查'}</button>`}
        ${result?.passed ? `<button data-club-action="next">继续：${esc(tasks[step+1])}</button>` : ''}</div>` : ''}${resultMarkup(result)}`}
    ${project.feedback?.length ? `<section class="callout"><h3>老师的反馈</h3>${project.feedback.slice().reverse().map(item=>`<p><strong>${esc(item.teacher)}</strong> · ${esc(item.note)}</p>`).join('')}</section>` : ''}
    <p id="club-error" role="alert"></p></div></section>`;
}

const draftStatusMarkup = `<p id="club-save-status" class="muted" role="status">草稿会自动保存</p>
  <div id="club-draft-conflict" class="callout amber" hidden>
    <p>以下内容在两处都有改动。选择其中一份，其他字段的改动会一起保留。</p>
    <div id="club-conflict-comparison"></div>
    <div class="actions"><button type="button" id="club-restore-draft">冲突处用浏览器版本</button><button type="button" id="club-keep-saved">冲突处用本机版本</button></div>
  </div>`;

export function bindClub({ post, deviceStore, onRoute, onRetest, onProject }) {
  const root = document.querySelector('#club-root');
  let project, disposed = false, busy = false, timer, cleanupEditor;
  let savedBody, pending, activeSave, conflict;
  let transition, receipt;

  function paintReceipt() {
    root.querySelector('#club-pending-receipt')?.remove();
    if (!receipt?.current) return;
    const panel=document.createElement('div');
    panel.id='club-pending-receipt';
    panel.className='callout amber';
    panel.innerHTML='<p>有一项挑战提交尚未收到回执。</p><div class="actions"><button type="button">重试原提交</button><button type="button">忽略回执</button></div>';
    root.querySelector('#club-error').before(panel);
    const [retry,dismiss]=panel.querySelectorAll('button');
    retry.onclick=()=>perform(receipt.current.action,false,receipt.current);
    dismiss.onclick=()=>{receipt.set(null);paintReceipt();};
  }

  function paint() {
    cleanupEditor?.();
    root.innerHTML = markup(project);
    onProject?.(project);
    onRetest?.(project.challenge?.retest);
    const editor = root.querySelector('#club-code');
    if (editor) {
      const controller = bindCodeEditor(editor);
      cleanupEditor = () => controller?.dispose();
      const location = (editingFollowup(project.challenge)?project.challenge.retest.followup:
        project.challenge?.passedAt ? project.challenge.retest : project.challenge)?.location;
      root.querySelector('#club-error-line')?.addEventListener('click',()=>{
        controller?.locate(location.line,location.column);
      });
    }
    root.querySelectorAll('[data-club-action]').forEach(button =>
      button.addEventListener('click', () => perform(button.dataset.clubAction, button.hasAttribute('data-club-preview'))));
    root.querySelector('[data-workspace-route]')?.addEventListener('click', onRoute);
    const review=root.querySelector('[data-line-review]');
    if (review) bindLineReview(review,body=>post('/api/club-project',body));
    bindGuidedPractice(root,post);
    paintReceipt();
  }

  function collect() {
    const values = Object.fromEntries([...root.querySelectorAll('[name]')].map(field => [field.name, field.value]));
    return { step: project.step, code: root.querySelector('#club-code')?.value, form: values };
  }

  function draftKey() {
    return 'devlabs-club-draft:' + project.directory + ':' +
      (editingFollowup(project.challenge)?'followup':project.challenge?.passedAt?'retest':project.step);
  }

  function status(message) {
    const label = root.querySelector('#club-save-status');
    if (label && !disposed) label.textContent = message;
  }

  function backup(body) {
    const value = { base: savedBody, body };
    const raw = JSON.stringify(value);
    try {
      deviceStore.setItem(draftKey(), raw);
      value.raw = raw;
    } catch {}
    pending = value;
    status(value.raw ? '草稿已暂存到浏览器，正在保存到本机…' : '正在保存到本机…');
  }

  function clearBackup(raw) {
    try {
      if (raw && deviceStore.getItem(draftKey()) === raw) deviceStore.removeItem(draftKey());
    } catch {}
  }

  function applyDraft(body) {
    const editor = root.querySelector('#club-code');
    if (editor && typeof body.code === 'string') editor.value = body.code;
    for (const field of root.querySelectorAll('[name]')) {
      if (typeof body.form[field.name] === 'string') field.value = body.form[field.name];
    }
    editor?.dispatchEvent(new Event('input', { bubbles: true }));
    if (!editor) edited();
  }

  function compareDrafts(base, browser) {
    const localVersion = { ...savedBody, form: { ...savedBody.form } };
    const browserVersion = { ...savedBody, form: { ...savedBody.form } };
    const differences = [];
    function merge(label, original, local, edited) {
      if (typeof edited !== 'string' || edited === local || edited === original) return [local, local];
      if (local === original) return [edited, edited];
      differences.push({ label, local, edited });
      return [local, edited];
    }
    if (typeof savedBody.code === 'string') {
      [localVersion.code, browserVersion.code] = merge('报名规则 signup.cjs', base?.code, savedBody.code, browser.code);
    }
    for (const field of root.querySelectorAll('[name]')) {
      const label = field.closest('label')?.querySelector('.field-label')?.textContent || field.name;
      [localVersion.form[field.name], browserVersion.form[field.name]] = merge(
        label, base?.form?.[field.name], savedBody.form[field.name], browser.form[field.name]
      );
    }
    return { differences, localVersion, browserVersion };
  }

  function restoreDraft() {
    if (project.step === 3 && (!project.challenge ||
      (project.challenge.passedAt&&!editingRetest(project.challenge)&&!editingFollowup(project.challenge)))) return;
    savedBody = collect();
    let raw, value;
    try {
      raw = deviceStore.getItem(draftKey());
      value = JSON.parse(raw);
    } catch { return; }
    if (value?.body?.step !== project.step || !value.body.form) return;
    function useVersion(version) {
      if (JSON.stringify(version) !== JSON.stringify(savedBody)) {
        applyDraft(version);
        return;
      }
      clearBackup(raw);
      status('已保存到本机');
    }
    if (JSON.stringify(value.base) === JSON.stringify(savedBody)) {
      useVersion(value.body);
      return;
    }
    const { differences, localVersion, browserVersion } = compareDrafts(value.base, value.body);
    if (!differences.length) {
      useVersion(localVersion);
      return;
    }
    conflict = true;
    const panel = root.querySelector('#club-draft-conflict');
    panel.querySelector('#club-conflict-comparison').innerHTML = differences.map(({ label, local, edited }) =>
      `<details><summary>${esc(label)}</summary>
        <div class="club-draft-sides"><div><strong>本机版本</strong><pre>${esc(local || '（空）')}</pre></div>
        <div><strong>浏览器版本</strong><pre>${esc(edited || '（空）')}</pre></div></div>
      </details>`
    ).join('');
    panel.hidden = false;
    const controls = root.querySelectorAll('[data-club-action], input, textarea');
    controls.forEach(element => element.disabled = true);
    status('浏览器草稿等待确认');
    function resolveConflict(restore) {
      conflict = false;
      panel.hidden = true;
      controls.forEach(element => element.disabled = false);
      useVersion(restore ? browserVersion : localVersion);
      (root.querySelector('#club-code') || root.querySelector('[name]'))?.focus();
    }
    panel.querySelector('#club-restore-draft').onclick = () => resolveConflict(true);
    panel.querySelector('#club-keep-saved').onclick = () => resolveConflict(false);
  }

  async function save() {
    clearTimeout(timer);
    while (activeSave) await activeSave;
    if (!pending || busy || disposed) return;
    const draft = pending;
    activeSave = post('/api/club-project', {
      ...draft.body, baseCode: savedBody?.code, baseForm: savedBody?.form,
      action: editingFollowup(project.challenge)?'challenge-retest-followup-save':
        project.challenge?.passedAt ? 'challenge-retest-save' : project.step === 3 ? 'challenge-save' : 'save'
    });
    try {
      await activeSave;
      savedBody = draft.body;
      if (pending === draft) {
        clearBackup(draft.raw);
        pending = null;
        status('已保存到本机');
      } else {
        backup(pending.body);
      }
    } catch (error) {
      status(pending?.raw ? '已保留浏览器草稿，本机保存失败' : '本机保存失败，草稿仍在页面中');
      throw error;
    } finally {
      activeSave = null;
    }
  }

  function report(error) {
    const target = root.querySelector('#club-error') || root;
    if (!disposed) target.textContent = error.message;
  }

  async function perform(action, preview, retry) {
    if (busy || conflict) return;
    if (action === 'restore-regression' && project.regressionIssue !== 'missing' &&
        !confirm('将恢复第二关确认的反例，并把当前回归文件备份到练习仓库外。继续吗？')) return;
    const body = collect(), step = project.step;
    const tracked = ['challenge-counterexample','challenge-check','challenge-retest-check','challenge-retest-followup-check'].includes(action);
    const isTransition = ['next','deliver'].includes(action);
    const submitted = { action, ...body };
    if (!retry && tracked && receipt.current &&
        JSON.stringify(receipt.current.submitted)!==JSON.stringify(submitted)) {
      report(new Error('请先重试上一项提交，或忽略它的回执。'));
      return;
    }
    clearTimeout(timer);
    if (isTransition) {
      const payload = JSON.stringify({ action, ...body });
      if (transition?.payload !== payload) transition = { payload, id: crypto.randomUUID() };
    }
    root.querySelectorAll('button,input,textarea').forEach(element => element.disabled = true);
    busy = true;
    try {
      await activeSave?.catch(() => {});
      let payload = retry?.payload || {
        ...body, baseCode: savedBody?.code, baseForm: savedBody?.form, action,
        requestId: isTransition ? transition.id : undefined
      };
      if (tracked && !retry) {
        if (receipt.current) payload=receipt.current.payload;
        else {
          payload.requestId=crypto.randomUUID();
          receipt.set({action,submitted,payload});
        }
      }
      const draft = pending;
      const updated = await post('/api/club-project', payload);
      if (isTransition) transition = null;
      if (tracked) receipt.set(null);
      const keepDraft = retry && draft && JSON.stringify(draft.body)!==JSON.stringify(retry.submitted) &&
        !updated.challenge?.retest?.passedAt;
      if (!keepDraft) clearBackup(draft?.raw);
      pending = null;
      project = updated;
      if (disposed) return;
      paint();
      savedBody = collect();
      if (keepDraft) restoreDraft();
      status(action === 'restore-regression' ? '已恢复回归反例，请重新运行回归检查' : '已保存到本机');
      if (action.startsWith('challenge-')) {
        const target = root.querySelector('#club-challenge-result') || root.querySelector('.club-body h3');
        target.tabIndex = -1;
        target.focus();
        return;
      }
      if (project.step !== step) {
        const heading = root.querySelector('#club-task-title') || root.querySelector('h2');
        heading.tabIndex = -1;
        heading.focus();
        heading.scrollIntoView({ block: 'center' });
      } else {
        const checked = root.querySelector(preview ? '.club-roster' : action === 'trial' ? '#club-trial-result' : action === 'hint' ? '.club-hints' : '#club-check-result');
        if (checked && ['trial', 'signup', 'validate', 'next', 'deliver', 'hint'].includes(action)) {
          checked.tabIndex = -1;
          checked.focus({ preventScroll: true });
          checked.scrollIntoView({ block: 'nearest' });
        } else {
          const focusAction = action === 'restore-regression' ? 'validate' : action;
          root.querySelector('[data-club-action="' + focusAction + '"]')?.focus({ preventScroll: true });
        }
      }
    } catch (error) {
      if (tracked && error.status>=400 && error.status<500 && error.status!==409) receipt.set(null);
      paintReceipt();
      report(error);
      if (pending) timer = setTimeout(() => save().catch(report), 450);
    } finally {
      busy = false;
      if (!disposed && !conflict) root.querySelectorAll('button,input,textarea').forEach(element => element.disabled = false);
    }
  }

  function edited() {
    if (!project || busy || conflict) return;
    const body = collect();
    backup(body);
    if (body.code !== savedBody?.code) {
      root.querySelector('[data-club-action="next"]')?.remove();
      root.querySelector('#club-check-result')?.remove();
    }
    root.querySelector('#club-trial-result')?.remove();
    root.querySelector('#club-challenge-result')?.remove();
    clearTimeout(timer);
    timer = setTimeout(() => save().catch(report), 450);
  }
  root.addEventListener('input', edited);
  root.innerHTML = '<p id="club-open-status" role="status">正在打开报名项目…</p><button id="club-retry" hidden>重新打开</button>';
  const openingStatus = root.querySelector('#club-open-status');
  const retry = root.querySelector('#club-retry');
  async function open() {
    retry.disabled = true;
    openingStatus.textContent = '正在打开报名项目…';
    try {
      const value = await post('/api/club-project', { action: 'open' });
      if (!disposed) {
        project = value;
        receipt = pendingRequest('devlabs-club-receipt:'+project.directory);
        paint();
        restoreDraft();
      }
    } catch (error) {
      if (!disposed) {
        openingStatus.textContent = error.message;
        retry.hidden = false;
      }
    } finally {
      retry.disabled = false;
    }
  }
  retry.onclick = open;
  open();
  return {
    async beforeLeave() {
      if (busy) throw new Error('项目正在运行，请等结果返回。');
      try { await save(); }
      catch (error) {
        let backedUp = false;
        try { backedUp = Boolean(pending?.raw && deviceStore.getItem(draftKey()) === pending.raw); }
        catch {}
        if (!backedUp) throw error;
        return { message: '本机同步未完成。草稿已保留在当前浏览器，可回到项目继续。' };
      }
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      cleanupEditor?.();
    }
  };
}
