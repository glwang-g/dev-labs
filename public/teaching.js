import {apiFetch, session as accountSession} from './account-api.js';
import {contextMarkup} from './task-reference.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=value=>value?new Date(value).toLocaleString('zh-CN'):'';
const outcomes={pass:'现场展示了目标能力','needs-practice':'需要补练','not-observed':'尚未观察到'};
const helps={none:'没有帮助',hint:'教师或内置提示',ai:'AI 辅助',external:'外部材料或其他帮助'};
const states={assigned:'待开始',working:'补练中','awaiting-review':'待教师追问',completed:'教师已完成复核'};
const kinds={baseline:'开始前基线',difficulty:'训练卡点',transfer:'陌生变式',delayed:'延迟表现',review:'现场追问'};
const drafts=new Map();
const submissions=new Map();
const verdictClass=item=>item.reviewOutcome==='confirmed'||item.reviewPassed||item.passed?'passed':item.status==='unassessed'&&item.reviewOutcome!=='needs-practice'?'unassessed':'failed';
const evaluationLabel=item=>item.reviewOutcome==='confirmed'||item.reviewPassed?'人工核对确认':item.status==='unassessed'&&item.reviewOutcome!=='needs-practice'?'自动无法评估':item.passed?'通过':'待补练';
export const teachingMarkup=()=>`<div class="intro"><div><div class="eyebrow">LEARNING DETAIL</div><h1>从一次作答，走到下一次进步。</h1><p>查看尝试与考核，记录现场追问，安排补练，再回来检查变化。</p></div></div><div id="teaching-root"><p id="teaching-load-status" role="status">正在读取学习详情…</p><button id="teaching-retry" hidden>重新读取</button></div>`;
function reviewMarkup(review){return `<div class="teacher-note"><strong>第 ${review.round} 轮 · ${review.verdict==='confirmed'?'已展示理解':'继续补练'}</strong><p>${esc(review.note)}</p>${review.prompt?`<p>追问：${esc(review.prompt)}</p>`:''}<span class="muted">${date(review.at)} · ${helps[review.help]||'未记录帮助'} · 教师观察</span></div>`;}

function skillEvidence(report, unit, variant) {
 const key=unit.id+':'+variant;
 const matches=report.attempts.filter(attempt=>attempt.question.skillKeys?.includes(key));
 // Legacy attempts without explicit skill keys remain in their original history.
 const reviews=report.teaching.assignments.filter(item=>item.unitId===unit.id&&item.variant===variant).flatMap(item=>item.reviews);
 const group=(title,rows,render=attemptMarkup)=>`<details><summary>${title} · ${rows.length} 条</summary>
   ${rows.length?rows.slice().reverse().map(render).join(''):'<p>暂无已归入本技能的证据。</p>'}</details>`;
 return group('训练与指定补练',matches.filter(a=>['training','teacher-practice'].includes(a.mode)))+
   group('已结束的独立考核',matches.filter(a=>a.mode==='assessment'&&a.assessmentPurpose!=='delayed'))+
   group('教师追问',reviews,reviewMarkup)+
   group('延迟复测',matches.filter(a=>a.mode==='assessment'&&a.assessmentPurpose==='delayed'))+
   group('复测后的匹配补练',matches.filter(a=>a.mode==='retention-practice'));
}
export function studentFeedbackMarkup(teaching={observations:[],assignments:[]},activeExam=false){
 const pending=teaching.assignments.filter(a=>a.status!=='completed'),completed=teaching.assignments.filter(a=>a.status==='completed');
 const card=a=>`<article class="feedback-card ${a.status==='completed'?'feedback-complete':''}"><div class="feedback-title"><strong>${esc(a.unitTitle)} · ${esc(a.concept)}</strong><span class="badge">${states[a.status]}</span></div><p>${esc(a.reason)}</p><p>第 ${a.round} 轮补练：${a.completedPasses||0} / ${a.requiredPasses} 项验收通过</p>${a.reviews.map(reviewMarkup).join('')}${['assigned','working'].includes(a.status)?`<button class="primary" data-teacher-practice="${a.id}" ${activeExam?'disabled':''}>${a.status==='working'?'继续指定补练':'开始指定补练'} →</button>`:a.status==='awaiting-review'?'<p class="muted">补练验收已完成，等待教师现场追问。独立考核结果单独记录。</p>':''}</article>`;
 const evaluationNotices=(teaching.evaluations||[]).slice(-5).map(e=>'<p class="callout amber">自动验收核对 · '+esc(e.unitTitle||'本题')+' · '+(e.status==='pending'?'待教师核对，不计为答错':e.verdict==='confirmed'?'人工核对确认；原自动结果保留':'建议补练：'+esc(e.note))+'</p>').join('');
 const observations=teaching.observations.slice(-5).reverse();
 if(!pending.length&&!completed.length&&!observations.length)return evaluationNotices;
 return `${evaluationNotices}<section class="panel teacher-feedback"><div class="panel-head">教师反馈与补练${pending.length?`<span class="badge">${pending.length} 项待跟进</span>`:''}</div><div class="below-body">${activeExam&&pending.length?'<p class="muted">请先完成当前独立考核，再开始指定补练。</p>':''}${pending.map(card).join('')}${completed.length?`<details><summary>已完成的教师补练（${completed.length}）</summary>${completed.map(card).join('')}</details>`:''}${observations.length?`<details><summary>教师观察与追问</summary>${observations.map(o=>`<div class="teacher-note"><strong>${kinds[o.kind]} · ${outcomes[o.outcome]}</strong>${o.prompt?`<p>追问：${esc(o.prompt)}</p>`:''}<p>${esc(o.note)}</p><span class="muted">${date(o.at)} · ${helps[o.help]}</span></div>`).join('')}</details>`:''}</div></section>`;
}
function attemptMarkup(a){
 const label=a.mode==='diagnostic'?'入口诊断（不计通关）':a.mode==='assessment'?(a.assessmentPurpose==='delayed'?'延迟复测':'独立考核'):
  a.mode==='teacher-practice'?'教师指定补练':a.mode==='retention-practice'?'复测后匹配补练':'训练';
 return `<details class="attempt-detail"><summary><span class="${verdictClass(a)}">${a.status==='unassessed'||a.reviewOutcome?esc(evaluationLabel(a)):a.passed?'✓ 通过':'↳ 待修正'}</span> · ${esc(a.question.concept||'综合应用')} · ${label} · ${date(a.at)}</summary><p>${esc(a.question.brief)}</p>${a.question.context?'<details><summary>本次题目输入与输出约定</summary>'+contextMarkup(a.question.context)+'</details>':''}${a.legacy?'<p class="muted">升级前保留的考核记录；缺失的时间、提示与工程快照不作补造。</p>':''}${a.question.options?`<ol start="0">${a.question.options.map(o=>`<li>${esc(o)}</li>`).join('')}</ol>`:''}${a.studentTests?.length?'<p>本次完整验收包含 '+a.studentTests.length+' 个学生自建回归用例。</p>':''}${a.code?`<p class="field-label">${a.question.kind==='predict'?'题目程序':'学生提交代码'}</p><pre class="terminal">${esc(a.code)}</pre>`:''}${a.answer!==null?`<p>学生答案：<strong>${esc(a.answer)}</strong></p>`:''}${a.output!==undefined?`<p>真实输出：${esc(a.output)}</p>`:''}${a.error?`<pre class="terminal ${a.status==='unassessed'?'unassessed':'failed'}">${esc(a.error)}</pre>`:''}${a.projectSnapshot?`<details><summary>本次工程快照</summary>${Object.entries(a.projectSnapshot).map(([file,code])=>`<p>${esc(file)}</p><pre class="terminal">${esc(code)}</pre>`).join('')}</details>`:''}${a.checks?.length?`<details ${a.passed?'':'open'}><summary>验收检查（${a.checks.filter(c=>c.passed).length}/${a.checks.length}）</summary>${a.checks.map(c=>`<div class="check"><span class="${c.status==='unassessed'?'unassessed':c.passed?'passed':'failed'}">${c.status==='unassessed'?'?':c.passed?'✓':'×'}</span><div>${esc(c.name)}${!c.passed?`<pre class="check-detail">${esc(c.detail||JSON.stringify({input:c.input,actual:c.actual,expected:c.expected},null,2))}</pre>`:''}</div></div>`).join('')}</details>`:''}<p class="muted">本题提示 ${a.hintsUsed||0} 次 · 知识点查阅 ${a.knowledgeViews||0} 次${a.sourceHash?' · 代码摘要 '+esc(a.sourceHash.slice(0,12)):''}</p></details>`;
}
export function bindTeaching({unitId='values',onUnitChange=()=>{}}={}){
 const root=document.querySelector('#teaching-root');let selected=unitId,report,operation,disposed=false;
 const attached=()=>!disposed&&root.isConnected;
 const draftKey=form=>JSON.stringify([accountSession.principal?.id,accountSession.learnerId,selected,form.id]);
 function capture(){for(const form of root.querySelectorAll('form'))drafts.set(draftKey(form),Object.fromEntries(new FormData(form)));}
 function restore(){for(const form of root.querySelectorAll('form')){for(const [key,value] of Object.entries(drafts.get(draftKey(form))||{})){const input=form.elements.namedItem(key);if(input)input.value=value;}}}
 async function load(requested=selected,beforeDraw){
  const response=await apiFetch('/api/teaching?unitId='+encodeURIComponent(requested));
  const data=await response.json();
  if(!response.ok)throw new Error(data.error);
  if(!attached())return;
  report=data;
  selected=requested;
  beforeDraw?.();
  draw();
 }
 function disableControls(){
  const controls=[...root.querySelectorAll('button,input,textarea,select')].map(el=>({el,disabled:el.disabled}));
  controls.forEach(({el})=>el.disabled=true);
  return ()=>controls.forEach(({el,disabled})=>el.disabled=disabled);
 }
 async function submit(body,form) {
  if (operation) return;
  capture();
  const key = draftKey(form);
  const payload = JSON.stringify(body);
  let submission = submissions.get(key);
  if (submission?.payload !== payload) {
   submission = { payload, requestId: crypto.randomUUID(), saved: false };
   submissions.set(key, submission);
  }
  operation = 'submit';
  const enable = disableControls();
  try {
   if (!submission.saved) {
    const response = await apiFetch('/api/teaching', {
     method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({...body,requestId:submission.requestId})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    submission.saved = true;
   }
   await load(selected, () => {
    drafts.delete(key);
    submissions.delete(key);
   });
   if (attached()) root.querySelector('#teaching-status').textContent = '已保存，学生工作台同步显示。';
  } catch (error) {
   if (attached()) root.querySelector('#teaching-status').textContent = submission.saved
    ? '记录已保存，详情暂时未刷新。再次提交可刷新详情。'
    : error.message;
  } finally {
   enable();
   operation = null;
  }
 }
 function draw(){
  const u=report.units.find(u=>u.id===selected)||report.units[0];selected=u.id;onUnitChange(selected);
  const assessments=report.assessments,observations=report.teaching.observations.filter(o=>o.unitId===u.id),assignments=report.teaching.assignments.filter(a=>a.unitId===u.id);
  const examOptions='<option value="">关联整个单元</option>'+assessments.slice().reverse().map(e=>`<option value="${e.id}">${e.purpose==='delayed'?'延迟复测':e.target==='stage'?'阶段综合考核':'单元考核'} · ${evaluationLabel(e)} · ${date(e.finishedAt)}</option>`).join('');
  const evaluations=(report.teaching.evaluations||[]).filter(e=>e.unitId===u.id);
  const evaluationPanel=evaluations.length?`<section class="panel teaching-section evaluation-queue"><div class="panel-head">自动无法评估 · 人工核对</div><div class="below-body"><p>只核对自动无法判定的规则；明确失败的检查不能由这里改为通过。原始自动结果与人工结论分别保留。</p>${evaluations.map(e=>`<article class="feedback-card" data-evaluation-card="${e.id}"><strong>${e.status==='pending'?'待核对':'已核对 · '+(e.verdict==='confirmed'?'确认通过':'建议补练')}</strong><p>${esc(e.reason)}</p>${report.attempts.filter(a=>a.id===e.attemptId).map(attemptMarkup).join('')}${e.status==='pending'?`<form id="evaluation-${e.id}" data-evaluation-review="${e.id}"><label class="field-label">核对依据<textarea name="note" class="text-field" rows="3" required minlength="10" maxlength="4000" placeholder="记录具体调用关系、代码依据与现场验证结果。"></textarea></label><div class="actions"><button type="submit" name="verdict" value="confirmed" class="primary">确认无法评估项符合要求</button><button type="submit" name="verdict" value="needs-practice">需要补练</button></div></form>`:'<p>'+esc(e.note)+'</p>'}</article>`).join('')}</div></section>`:'';
  const experimentPanel=selected==='debug'&&(report.debugExperiments||[]).length?`<section class="panel teaching-section"><div class="panel-head">学生自建反例与试运行</div><div class="below-body"><p>试运行与正式通过分别记录；下列预期由学生填写，再依据需求独立核对。</p>${report.debugExperiments.slice().reverse().map(t=>`<details class="debug-experiment"><summary>${t.exposesBug?'已暴露初始缺陷':t.expectedValid?'预期正确，尚未暴露缺陷':'预期需核对'} · ${date(t.at)}</summary><pre class="terminal">${esc(JSON.stringify(t.test.calls||t.test.args,null,2))}\n学生预期：${esc(JSON.stringify(t.test.expected))}</pre><p>初始实际：${esc(JSON.stringify(t.baseline.actual))}；本次实际：${esc(JSON.stringify(t.candidate.actual))}</p><details><summary>本次代码与调试输出</summary><pre class="terminal">${esc(t.code)}</pre><pre class="terminal">${esc((t.candidate.logs||[]).map(l=>l.text).join('\n'))}</pre></details></details>`).join('')}</div></section>`:'';
  const training=report.attempts.filter(a=>a.mode!=='assessment');
  root.innerHTML=`<section class="panel teaching-selector"><label class="field-label">能力单元<select id="teaching-unit" class="text-field">${report.units.map(x=>`<option value="${x.id}" ${x.id===u.id?'selected':''}>${x.stage} · ${esc(x.title)}</option>`).join('')}</select></label><p>${esc(u.goal)}</p><div class="world-metrics"><span>训练覆盖 ${u.trained.length}/${u.trainingCount}</span><span>自动单元考核：${u.automaticPassed?'通过':'尚未通过'}${u.verificationSource==='manual'?' · 人工核对已确认':''}</span><span>系统待补练：${u.needs} 项</span><span>教师观察：${observations.length} 条</span></div><p id="teaching-status" role="status" aria-live="polite"></p></section>${report.activeAssessment?`<div class="callout amber">独立考核${report.activeAssessment.paused?'已保存暂停':'进行中'}，已作答 ${report.activeAssessment.index}/${report.activeAssessment.total} 题。交卷后再展示本次答案与检查结果。</div>`:''}
  ${evaluationPanel}<section class="panel teaching-section"><div class="panel-head">独立考核历史<span class="muted">自动验收结果</span></div><div class="below-body">${assessments.length?assessments.slice().reverse().map(e=>`<details class="assessment-detail"><summary>${e.purpose==='delayed'?'延迟复测':e.target==='stage'?e.stage+' 阶段综合考核':'单元独立考核'} · <span class="${verdictClass(e)}">${evaluationLabel(e)}</span>${e.legacyContent?' · 旧版内容':''} · ${date(e.finishedAt)}</summary>${report.attempts.filter(a=>a.examId===e.id).map(attemptMarkup).join('')}</details>`).join(''):'<p>本单元尚无已结束的考核。</p>'}</div></section>
  ${experimentPanel}<section class="panel teaching-section"><div class="panel-head">训练与补练尝试<span class="muted">代码、检查与提示分别保留</span></div><div class="below-body">${training.length?training.slice().reverse().map(attemptMarkup).join(''):'<p>尚无带作答快照的训练记录。升级前的训练事件仍保留在学习日志。</p>'}</div></section>
  <div class="teacher-columns teaching-section"><section class="panel"><div class="panel-head">记录观察与追问</div><div class="below-body"><form id="observation-form"><label class="field-label">关联记录<select name="assessmentId" class="text-field">${examOptions}</select></label><label class="field-label">观察类型<select name="kind" class="text-field">${Object.entries(kinds).map(([key,value])=>`<option value="${key}" ${key==='review'?'selected':''}>${value}</option>`).join('')}</select></label><label class="field-label">现场结论<select name="outcome" class="text-field">${Object.entries(outcomes).map(([key,value])=>`<option value="${key}" ${key==='not-observed'?'selected':''}>${value}</option>`).join('')}</select></label><label class="field-label">实际帮助<select name="help" class="text-field">${Object.entries(helps).map(([key,value])=>`<option value="${key}">${value}</option>`).join('')}</select></label><label class="field-label">现场追问<textarea name="prompt" class="text-field" rows="2" placeholder="例如：移动这一行赋值，输出会发生什么变化？"></textarea></label><label class="field-label">学生表现与反馈<textarea name="note" class="text-field" rows="3" required minlength="10" maxlength="4000" placeholder="记录具体回答、操作或反例，至少 10 字。"></textarea></label><button class="primary" type="submit">保存观察并反馈</button></form></div></section>
  <section class="panel"><div class="panel-head">安排针对性补练</div><div class="below-body"><form id="assignment-form"><label class="field-label">薄弱概念<select name="variant" class="text-field">${u.concepts.map((c,i)=>`<option value="${i}">${esc(c)}</option>`).join('')}</select></label><label class="field-label">通过任务数<input name="requiredPasses" class="text-field" type="number" min="1" max="5" value="2" required></label><label class="field-label">关联考核<select name="assessmentId" class="text-field">${examOptions}</select></label><label class="field-label">关联教师观察<select name="observationId" class="text-field"><option value="">不关联观察</option>${observations.slice().reverse().map(o=>`<option value="${o.id}">${date(o.at)} · ${esc(o.note.slice(0,35))}</option>`).join('')}</select></label><label class="field-label">补练原因与建议<textarea name="reason" class="text-field" rows="3" required minlength="10" maxlength="4000" placeholder="告诉学生需要练什么、为什么，以及怎样验证。"></textarea></label><p class="muted">使用对应概念的新题号与数据。补练通过后进入教师追问，自动考核成绩保持独立。</p><button class="primary" type="submit">发送到学生待办</button></form></div></section></div>
  <section class="panel teaching-section"><div class="panel-head">指定补练与后续变化</div><div class="below-body">${assignments.length?assignments.slice().reverse().map(a=>`<article class="feedback-card ${a.status==='completed'?'feedback-complete':''}" data-assignment-card="${a.id}"><div class="feedback-title"><strong>${esc(a.concept)}</strong><span class="badge">${states[a.status]}</span></div><p>${esc(a.reason)}</p><p>第 ${a.round} 轮：${a.completedPasses||0}/${a.requiredPasses} 项通过</p>${a.attemptIds.length?`<details><summary>查看补练前后记录（${a.attemptIds.length} 次尝试）</summary>${report.attempts.filter(x=>a.attemptIds.includes(x.id)).map(attemptMarkup).join('')}</details>`:''}${a.reviews.map(reviewMarkup).join('')}${a.status==='awaiting-review'?`<form id="review-${a.id}" data-assignment-review="${a.id}"><label class="field-label">现场追问<textarea name="prompt" class="text-field" rows="2"></textarea></label><label class="field-label">实际帮助<select name="help" class="text-field">${Object.entries(helps).map(([key,value])=>`<option value="${key}">${value}</option>`).join('')}</select></label><label class="field-label">观察与再验证结果<textarea name="note" class="text-field" rows="3" required minlength="10" maxlength="4000" placeholder="记录学生能否解释、修改和验证，至少 10 字。"></textarea></label><div class="actions"><button type="submit" name="verdict" value="confirmed" class="primary">记录：已展示理解</button><button type="submit" name="verdict" value="needs-practice">继续一轮补练</button></div></form>`:''}</article>`).join(''):'<p>尚未安排指定补练。</p>'}</div></section>
  <section class="panel teaching-section"><div class="panel-head">教师观察历史<span class="muted">与自动验收分开记录</span></div><div class="below-body">${observations.slice().reverse().map(o=>`<article class="teacher-note"><strong>${kinds[o.kind]} · ${outcomes[o.outcome]}</strong>${o.prompt?`<p>追问：${esc(o.prompt)}</p>`:''}<p>${esc(o.note)}</p><p class="muted">${date(o.at)} · ${helps[o.help]}</p></article>`).join('')||'<p>尚无现场观察。</p>'}</div></section>`;
  const skills=document.createElement('section');
  skills.className='panel teaching-section below-body';
  skills.innerHTML=`<h2>按技能查看学习证据</h2><label class="field-label">技能<select class="text-field">
    ${u.concepts.map((concept,index)=>`<option value="${index}">${esc(concept)}</option>`).join('')}
    </select></label><div data-skill-evidence></div>`;
  const picker=skills.querySelector('select'), evidence=skills.querySelector('[data-skill-evidence]');
  const show=()=>{evidence.innerHTML=skillEvidence(report,u,Number(picker.value));};
  picker.onchange=show;
  show();
  root.querySelector('.teaching-selector').after(skills);
  restore();
  root.querySelectorAll('[data-evaluation-review]').forEach(form=>form.onsubmit=e=>{e.preventDefault();submit({action:'resolve-evaluation',evaluationId:form.dataset.evaluationReview,note:form.elements.note.value,verdict:e.submitter.value},form);});
  root.querySelector('#teaching-unit').onchange=async event=>{
   if(operation)return;
   const picker=event.currentTarget;
   capture();
   operation='load';
   const enable=disableControls();
   root.querySelector('#teaching-status').textContent='正在读取所选单元…';
   try { await load(picker.value); }
   catch(error) {
    if(attached()){
     picker.value=selected;
     root.querySelector('#teaching-status').textContent='切换失败。仍在原单元：'+error.message;
    }
   } finally {
    enable();
    operation=null;
   }
  };
  root.querySelectorAll('form').forEach(form=>{form.addEventListener('input',capture);form.addEventListener('change',capture);});
  root.querySelector('#observation-form').onsubmit=e=>{e.preventDefault();submit({action:'observe',unitId:selected,...Object.fromEntries(new FormData(e.target))},e.target);};
  root.querySelector('#assignment-form').onsubmit=e=>{e.preventDefault();submit({action:'assign',unitId:selected,...Object.fromEntries(new FormData(e.target))},e.target);};
  root.querySelectorAll('[data-assignment-review]').forEach(form=>form.onsubmit=e=>{e.preventDefault();submit({action:'review-assignment',assignmentId:form.dataset.assignmentReview,...Object.fromEntries(new FormData(form)),verdict:e.submitter.value},form);});
 }
 const retry=root.querySelector('#teaching-retry');
 const loadStatus=root.querySelector('#teaching-load-status');
 async function open(){
  if(operation)return;
  operation='load';
  retry.disabled=true;
  loadStatus.textContent='正在读取学习详情…';
  try { await load(); }
  catch(error) {
   if(attached()){
    loadStatus.textContent='读取失败：'+error.message;
    retry.hidden=false;
   }
  } finally {
   retry.disabled=false;
   operation=null;
  }
 }
 retry.onclick=open;
 open();
 return {async beforeLeave(){if(operation==='submit')throw new Error('教师记录正在保存，请稍后切换。');if(!operation)capture();},dispose(){disposed=true;}};
}
