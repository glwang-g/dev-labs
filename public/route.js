import {apiFetch, session as accountSession} from './account-api.js';
import {debugJourneyMarkup,debugWorkbenchMarkup,bindDebugWorkbench} from './debug-workbench.js';
import {bindCodeEditor} from './code-editor.js';
import {runFeedbackMarkup,bindRunFeedback} from './run-feedback.js';
import {questionReferenceMarkup,questionDetailsMarkup,bindQuestionReference} from './task-reference.js';
import {labEntryMarkup,labTabsMarkup,labActionsMarkup,bindStageExamHints} from './labs.js';
import {studentFeedbackMarkup} from './teaching.js';
import {bindExamDraft,postRoute} from './route-exam-draft.js';
import {pendingRequest} from './pending-request.js';
const projectFiles = ['store.cjs', 'app.cjs', 'README.md'];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const draftText = draft => [['代码',draft?.code],['答案',draft?.answer],['反例参数',draft?.testArgs],['反例预期',draft?.testExpected]]
 .filter(([,value])=>value).map(([label,value])=>label+'\n'+value).join('\n\n');
export const routeMarkup=()=>`<div class="intro"><div><div class="eyebrow">JAVASCRIPT · 订单系统完整路线</div><h1>理解程序 → 解决问题 → 工程交付</h1><p>每个关卡都是可独立进入的 Lab。按需探索，也可以跟随推荐路线；诊断、训练与能力考核分别记录。</p></div></div><div id="route-root"><p id="route-load-status" role="status">正在恢复路线…</p><button id="route-retry" hidden>重新加载</button></div>`;
export function bindRoute({assignmentId=null,labId=null,resumeExamId=null}={}){
 let disposeStageHints=()=>{},disposeReference=()=>{},editor=null,disposeFeedback=()=>{},disposeDebug=()=>{};
 let busy=false,current,project,filename='store.cjs',timer,draftTimer,draftQueue=Promise.resolve(),disposed=false,teaching={observations:[],assignments:[]};
 const host=document.querySelector('#route-root');
 let retentionTarget=new URLSearchParams(location.search).get('retention');
 const attached=()=>!disposed&&host?.isConnected;
 const projectStatus = () => host.querySelector('#route-project-status');
 const canLeaveProjectDraft = () => current?.question?.kind === 'project' &&
  !(current.exam && !current.exam.finished && !current.exam.paused);
 let projectConflict;
 let assignmentConflict;
 let examDraft,remoteExamDraft;
 const pendingExamAnswer=pendingRequest('devlabs-route-answer:'+(accountSession.principal?.id||'local'));
 const activeExam=()=>current?.exam&&!current.exam.finished&&!current.exam.paused?current.exam:null;
 const draftKey = question => (accountSession.enabled ? accountSession.principal.id + ':' : '') + 'devlabs-route-draft:' + question.id;
 function readDraft(key, assignment = false) {
  try { return JSON.parse((assignment && sessionStorage.getItem(key)) || localStorage.getItem(key)); }
  catch { return null; }
 }
 function latestDraft(...drafts) {
  const at = draft => typeof draft.at === 'number' ? draft.at : Date.parse(draft.at) || 0;
  return drafts.filter(Boolean).reduce((latest, draft) => !latest || at(draft) > at(latest) ? draft : latest, null);
 }
 function showProjectFile() {
  const question = current.question;
  const key = draftKey(question);
  const previous = readDraft(key);
  const server = current.lab.projectDrafts?.[filename] || current.lab.draft;
  const saved = latestDraft(
   server?.questionId === question.id && server.file === filename ? server : null,
   previous?.file === filename ? previous : null,
   readDraft(key + ':' + filename)
  );
  const input = host.querySelector('#route-code');
  const actual = project[filename];
  projectConflict = saved?.code != null && saved.code !== actual && saved.baseCode !== actual ? saved : null;
  input.value = projectConflict ? actual : saved?.code ?? actual;
  host.querySelector('#route-project-conflict')?.remove();
  if (projectConflict) {
   const note = document.createElement('details');
   note.id = 'route-project-conflict';
   note.innerHTML = '<summary>工程文件已在别处更新。展开查看此前的浏览器草稿</summary><pre class="terminal">' + esc(projectConflict.code) + '</pre>';
   (input.closest('.code-editor') || input).before(note);
  }
 }
 async function persistDraft() {
  const question = current?.question;
  if (!question || current.exam && !current.exam.finished && !current.exam.paused) return;
  if (assignmentConflict) throw new Error('请选择要继续的补练草稿，再保存或运行。');
  const file = question.kind === 'project' ? filename : null;
  const body = {
   action:'lab-draft',
   ackOnly:true,
   labId:current.lab.id,
   questionId:question.id,
   code:projectConflict?.code ?? host.querySelector('#route-code')?.value ?? '',
   answer:host.querySelector('#route-answer')?.value ?? host.querySelector('[name=route-choice]:checked')?.value ?? '',
   testArgs:host.querySelector('#debug-test-args')?.value ?? null,
   testExpected:host.querySelector('#debug-test-expected')?.value ?? null,
   file,
   baseCode:file ? (projectConflict ? projectConflict.baseCode ?? null : project[file]) : null
  };
  const key = draftKey(question) + (file ? ':' + file : '');
  const write = async () => {
   if (question.assignmentId) {
    const server = current?.question?.id === question.id
     ? (file ? current.lab.projectDrafts?.[file] : current.lab.draft) : null;
    if (assignmentConflict && current?.question?.id === question.id) {
     throw new Error('请选择要继续的补练草稿，再保存或运行。');
    }
    body.baseRevision = server?.revision ?? null;
   }
   const response = await apiFetch('/api/route', {
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify(body)
   });
   const data = await response.json();
   if (!response.ok) {
    if (data.draftConflict && attached() && current.question?.id === question.id) showAssignmentConflict(data.draft, readDraft(key, true) || body);
    throw new Error(data.error);
   }
   if (question.assignmentId && data.draft && current?.question?.id === question.id) {
    current.lab.draft = data.draft;
    try {
     const newest = readDraft(key, true);
     if (newest && newest.baseRevision === body.baseRevision) sessionStorage.setItem(key, JSON.stringify({
      ...newest, baseRevision: data.draft.revision ?? null
     }));
    } catch {}
   }
   if (file && current?.question?.id === question.id) {
    current.lab.draft = data.draft;
    current.lab.projectDrafts ||= {};
    current.lab.projectDrafts[file] = data.draft;
   }
  };
  draftQueue = draftQueue.catch(()=>{}).then(write);
  await draftQueue;
 }
 function showAssignmentConflict(server, browser) {
  assignmentConflict = { server, browser };
  host.querySelector('#assignment-draft-conflict')?.remove();
  const section = document.createElement('section');
  section.id = 'assignment-draft-conflict';
  section.className = 'callout amber';
  section.tabIndex = -1;
  section.innerHTML = `<p>另一窗口保存了不同的补练草稿，请选择要继续的版本。</p>
   <details><summary>比较两份草稿</summary><div class="club-draft-sides">
   <div><strong>本机服务版本</strong><pre>${esc(draftText(server) || '（空）')}</pre></div>
   <div><strong>当前窗口版本</strong><pre>${esc(draftText(browser) || '（空）')}</pre></div></div></details>
   <div class="actions"><button type="button" data-use-draft="server">继续服务端版本</button>
   <button type="button" data-use-draft="browser">继续当前窗口版本</button></div>`;
  host.querySelector('#route-error').after(section);
  section.focus();
  section.querySelectorAll('button').forEach(button => button.onclick = () => routeAction(async () => {
   await draftQueue.catch(()=>{});
   const question = current.question;
   const file = question.kind === 'project' ? filename : null;
   const key = draftKey(question) + (file ? ':' + file : '');
   const local = readDraft(key, true) || browser;
   const response = await apiFetch('/api/route', {
    method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({...local, action:'lab-draft', ackOnly:true, labId:current.lab.id, questionId:question.id})
   });
   const data = await response.json();
   if (!response.ok && !data.draftConflict) throw new Error(data.error);
   if (!attached()) return;
   if ((data.draft?.revision ?? null) !== (server?.revision ?? null)) {
    showAssignmentConflict(data.draft, local);
    return;
   }
   const useServer = button.dataset.useDraft === 'server';
   current.lab.draft = data.draft;
   if (file) {
    current.lab.projectDrafts ||= {};
    current.lab.projectDrafts[file] = data.draft;
   }
   if (useServer) sessionStorage.removeItem(key);
   else sessionStorage.setItem(key, JSON.stringify({...local, at:Date.now(), baseRevision:data.draft?.revision??null}));
   localStorage.removeItem(key);
   draw();
   if (!useServer) await persistDraft();
  }));
 }
 async function routeAction(work, action) {
  if (busy || !attached()) return false;
  clearTimeout(timer);
  clearTimeout(draftTimer);
  busy = true;
  const loading = host.querySelector('#route-load-status');
  const problem = projectStatus() || host.querySelector('#route-error') || loading;
  if (problem) problem.textContent = loading ? '正在恢复路线…' : '';
  host.setAttribute('aria-busy', 'true');
  const controls = [...host.querySelectorAll('button,input,textarea,select')].map(el => ({el, disabled:el.disabled}));
  controls.forEach(({el}) => el.disabled = true);
  try {
   await work();
   return true;
  } catch (error) {
   const box = projectStatus() || host.querySelector('#route-error') || loading;
   if (box) {
    box.textContent = error.message;
    projectStatus()?.focus();
   }
   if (action === 'debug-test') {
    const debugError = host.querySelector('#debug-test-error');
    if (debugError) debugError.textContent = error.message;
   }
   const retry = host.querySelector('#route-retry');
   if (retry) retry.hidden = false;
   return false;
  } finally {
   controls.forEach(({el, disabled}) => el.disabled = disabled);
   busy = false;
   host.removeAttribute('aria-busy');
  }
 }
 function startAvailablePractice(ready) {
  if (!ready || !attached() || !current || current.question || ['pending', 'active'].includes(current.lab.entry.status)) return;
  return request('practice', { labId: current.lab.id });
 }
 async function request(action, extra = {}) {
  return routeAction(async () => {
   await draftQueue.catch(()=>{});
   const recovering=action==='exam-answer-recover';
   if (!recovering&&action !== 'resume') {
    if (pendingExamAnswer.current&&['answer','exam-pause'].includes(action)) {
     throw new Error('请先处理上次待确认的作答。');
    }
    await persistDraft();
    await examDraft?.flush();
   }
   let preservedFile;
   if (['answer','hint','practice','unit-exam','stage-exam','select','teacher-practice','diagnostic-start','exam-pause','retention-exam'].includes(action)) {
    const changingLab = ['practice','unit-exam','stage-exam','select','teacher-practice','diagnostic-start','retention-exam'].includes(action);
    preservedFile = await saveFile({allowConflict:changingLab && canLeaveProjectDraft()});
   }
   const exam=activeExam();
   const body=recovering?pendingExamAnswer.current:{action,...extra};
   if (!body) return;
   if(action==='resume'&&pendingExamAnswer.current)body.pendingAnswerId=pendingExamAnswer.current.requestId;
   if(exam&&['answer','exam-pause'].includes(action)){
    Object.assign(body,{examId:exam.id,questionId:current.question.id,draftRevision:examDraft?.revision()??null});
    if(action==='answer'){
     body.requestId=crypto.randomUUID();
     pendingExamAnswer.set(body);
    }
   }
   showPendingExamAnswer();
   const data=await postRoute(body);
   if(data.draftConflict){
    if(body.requestId)pendingExamAnswer.set(null);
    if(body.questionId===current?.question?.id)examDraft?.showConflict(data.draft);
    showPendingExamAnswer();
    throw new Error(data.error);
   }
   if(data.answerReceipt?.requestId===pendingExamAnswer.current?.requestId&&pendingExamAnswer.current){
    pendingExamAnswer.set(null);
    if(current?.question?.id!==data.route.question?.id)examDraft?.clear();
   }
   current = data.route;
   project = data.project;
   remoteExamDraft=data.examDraft;
   teaching = data.teaching || teaching;
   if (!attached()) return;
   const saved = preservedFile ? preservedFile + ' 已在别处更新，原草稿已保存。' : '';
   draw([saved, data.feedback].filter(Boolean).join(' '));
   if (['debug-test','debug-library-run'].includes(action)) {
    const panel = host.querySelector('.debug-test-editor');
    if (panel) panel.open = true;
    host.querySelector('.trial-result')?.scrollIntoView({block:'nearest',behavior:'smooth'});
   }
   if (action === 'remediation-practice') {
    host.querySelector('#route-code')?.focus();
    host.querySelector('#route-code')?.scrollIntoView({block:'center',behavior:'smooth'});
   }
   if (action === 'answer'&&!data.answerReceipt?.replayed) {
    drive();
    host.querySelector('.run-feedback')?.scrollIntoView({block:'nearest',behavior:'smooth'});
   }
  }, action);
 }
 function showPendingExamAnswer(){
  const box=host.querySelector('[data-pending-exam-answer]');
  if(box)box.hidden=!pendingExamAnswer.current;
 }
 async function saveFile({allowConflict = false} = {}){
  const input = host.querySelector('#route-code');
  if (!project || current?.question?.kind !== 'project' || !input) return;
  const file = filename;
  const content = input.value;
  await draftQueue.catch(()=>{});
  const baseContent = project[file];
  const r = await apiFetch('/api/file', {
   method:'POST',
   headers:{'content-type':'application/json'},
   body:JSON.stringify({file, content, baseContent})
  });
  if (!r.ok) {
   const result = await r.json();
   if (allowConflict && r.status === 409 && typeof result.currentContent === 'string') {
    project[file] = result.currentContent;
    showProjectFile();
    editor?.clear();
    return file;
   }
   throw new Error(result.error);
  }
  project[file] = content;
 }
 function drive(){
  const r=current,u=r.units.find(u=>u.id===r.selected),exam=r.exam;
  let action,extra={},label;
  if(exam?.purpose==='delayed'||r.lab.legacy||exam?.legacyContent||r.lab.lastResult?.status==='unassessed'&&!r.lab.lastResult?.reviewOutcome)return;
  if(exam&&!exam.finished&&!exam.paused)return;
  if(r.lab.source!=='recommended'&&!r.events.at(-1)?.assignmentId)return;
  const assigned=r.events.at(-1)?.assignmentId&&r.events.at(-1)?.passed?teaching.assignments.find(a=>a.id===r.events.at(-1).assignmentId):null;
  if(assigned){if(['assigned','working'].includes(assigned.status)){action='teacher-practice';extra={assignmentId:assigned.id};label='下一项指定补练';}else return;}
  else if(exam?.finished&&exam.passed&&r.events.at(-1)?.kind==='assessment-finished'){
    const next=r.units.find(x=>!x.locked&&!x.passed);
    const stageReady=!r.stages[u.stage]?.passed&&r.units.filter(x=>x.stage===u.stage).every(x=>x.passed);
    if(stageReady){action='stage-exam';extra={stage:u.stage};label='阶段综合考核';}
    else if(next){action='select';extra={unitId:next.id,entry:'recommended'};label=next.title;}
  }else if(!r.question){const next=r.labs.find(l=>!l.legacy&&l.unitId===u.id&&!u.trained.includes(l.variant));if(next){action='select';extra={labId:next.id,entry:'recommended'};label=next.title;}else{action=u.needs?(u.remediation?'remediation-practice':'practice'):'unit-exam';label=action==='practice'?'补练':'单元独立考核';extra=action==='practice'?{labId:r.lab.id}:{};}}
  const celebrate=exam?.finished&&exam.passed&&exam.target==='stage'&&r.events.at(-1)?.kind==='assessment-finished';
  if(!action&&!celebrate)return;
  const root=document.querySelector('#route-root');
  const go=async()=>{clearTimeout(timer);bar.remove();if(document.querySelector('#route-root')!==root)return;if(action){const ready=await request(action,extra);if(action==='select')await startAvailablePractice(ready);}else document.querySelector('[data-view=evidence]')?.click();};
  const bar=document.createElement(celebrate?'dialog':'div');bar.className=celebrate?'stage-celebration':'auto-next';
  if(celebrate){bar.innerHTML='<div class="confetti" aria-hidden="true">'+Array.from({length:24},()=>'<i></i>').join('')+'</div><div class="win-medal">✦</div><h2>'+exam.stage+' 综合考核通过</h2><p>训练覆盖、单元考核和阶段综合考核分别完成。</p><p>5 秒后'+(action?'进入下一阶段':'查看路线学习日志')+'。</p><div class="win-actions"><button class="primary" data-go>立即继续 →</button><button data-pause>留在本阶段回味</button></div>';document.body.append(bar);bar.showModal();bar.querySelector('[data-go]').onclick=go;bar.querySelector('[data-pause]').onclick=()=>{clearTimeout(timer);bar.remove();};bar.addEventListener('cancel',()=>{clearTimeout(timer);bar.remove();});}
  else {bar.innerHTML='已完成本项，5 秒后进入'+label+'。 <button>留在这里</button>';root.prepend(bar);bar.querySelector('button').onclick=()=>{clearTimeout(timer);bar.remove();};}
  timer=setTimeout(()=>{if(!document.hidden)go();else bar.remove();},5000);

 }
 function draw(feedback=''){
  if(!attached())return;disposeStageHints();disposeReference();disposeFeedback();disposeDebug();examDraft?.dispose();examDraft=null;editor?.dispose();editor=null;
  const r=current,u=r.units.find(u=>u.id===r.selected),q=r.question,exam=r.exam&&!r.exam.finished&&!r.exam.paused;
  const entryReady=!['pending','active'].includes(r.lab.entry.status);
  projectConflict = null;
  assignmentConflict = null;
  if (q?.kind === 'project') {
   const key = draftKey(q);
   const lastFile = latestDraft(r.lab.draft?.questionId === q.id ? r.lab.draft : null,
    readDraft(key), readDraft(key + ':active-file'))?.file;
   filename = projectFiles.includes(lastFile) ? lastFile : q.projectMode === 'api' ? 'app.cjs' : q.projectMode === 'all' ? 'README.md' : 'store.cjs';
  }
  history.replaceState(null,'',location.pathname+'?lab='+encodeURIComponent(r.lab.id));
  document.querySelector('#route-root').innerHTML=`${studentFeedbackMarkup(teaching,exam)}${r.debugContentNotice&&r.selected==='debug'?'<p class="callout amber">'+esc(r.debugContentNotice)+'</p>':''}${r.contentNotice&&r.selected==='aggregate'?'<p class="callout amber">'+esc(r.contentNotice)+'</p>':''}${r.lab.legacy?'<div class="callout amber">当前是旧版练习，原题和草稿继续保留。<button data-lab-open="'+r.lab.replacementId+'">进入新版练习 →</button></div>':''}${r.lab.returnTo&&!exam?'<div class="lab-entry actions"><button data-lab-open="'+r.lab.returnTo+'">← 返回刚才的 Lab</button><span class="muted">原现场已保存</span></div>':''}${r.exam?.finished&&r.exam.status==='unassessed'?'<p class="callout amber">本次考核已交卷，存在自动无法评估的项目，等待教师核对；未将这些项目记为答错。</p>':''}${r.exam&&!r.exam.finished&&r.exam.paused?'<div class="callout amber lab-entry">考核已保存，可以自由探索。<button data-route="exam-resume">恢复原考核 →</button></div>':''}<div class="stages">${['S0','S1','S2'].map(stage=>{const remaining=r.units.filter(u=>u.stage===stage&&!u.passed).length;const unavailable=Boolean(exam||remaining);const reason=exam?'请先完成或保存并离开当前考核。':remaining?`本阶段还有 ${remaining} 个单元未通过独立考核。先完成各单元的练习与独立考核。`:'已满足条件，可以参加阶段综合考核。';return `<section class="stage ${r.stages[stage]?.passed?'completed':'in-progress'}"><h3>${stage} · ${stage==='S0'?'程序认知':stage==='S1'?'语言应用':'工程基础'}</h3><p>${r.stages[stage]?.passed?(r.stages[stage]?.verificationSource==='manual'?'人工核对确认通过':'综合考核通过'):r.stages[stage]?.contentUpdated?'内容已更新，待完成新版验证':'等待综合考核'}</p><span class="stage-exam-control"><button data-stage-exam="${stage}" aria-disabled="${unavailable}" aria-describedby="${unavailable?'stage-tooltip-'+stage:'stage-reason-'+stage}">阶段综合考核</button>${unavailable?`<span id="stage-tooltip-${stage}" class="stage-tooltip" role="tooltip" hidden>${esc(reason)}</span>`:''}</span><p id="stage-reason-${stage}" class="stage-requirement">${esc(unavailable?exam?'当前考核尚未结束，可先完成或保存离开。':`还有 ${remaining} 个单元未通过独立考核`:'本阶段单元均已通过，可以开始')}</p></section>`;}).join('')}</div><div class="work-grid"><aside class="panel route-map"><div class="panel-head">能力地图 · 自由进入</div>${r.units.map(x=>`<button class="mission ${x.passed?'completed':x.id===r.selected?'in-progress':''}" data-route-select="${x.id}" ${exam?'disabled':''}><span><strong>${x.stage} · ${esc(x.title)}</strong><span class="mission-sub">${x.passed?(x.verificationSource==='manual'?'人工核对确认':'单元考核通过'):`训练 ${x.trained.length}/${x.trainingCount}`}</span></span></button>`).join('')}</aside><section class="panel"><div class="task-header"><p class="eyebrow">${esc(u.stage)} · ${esc(u.title)}</p><h2>${esc(r.lab.title)}</h2><p>${esc(u.goal)}</p><p>${u.needs?`需完成 ${u.needs} 个补练任务`:'训练、独立考核与综合考核分别记录。'}</p>${labTabsMarkup(r)}${labActionsMarkup(r)}</div><div class="below-body"><p id="route-error" role="alert"></p>${feedback?`<div class="callout">${esc(feedback)}</div>`:''}${!exam?labEntryMarkup(r):'<div class="actions"><button data-route="exam-pause">保存并离开考核</button></div>'}${!q&&r.lab.lastResult&&!exam?`<details><summary>回看上次代码与答案</summary>${r.lab.lastResult.code?'<pre class="terminal">'+esc(r.lab.lastResult.code)+'</pre>':''}<p>作答：${esc(r.lab.lastResult.answer??'工程验收')}</p></details>`:''}${!q&&!exam?runFeedbackMarkup(r.lab.lastResult):''}${exam?`<p class="badge">${r.exam.purpose==='delayed'?'延迟复测':r.exam.target==='stage'?'阶段综合考核':'单元独立考核'} ${r.exam.index+1}/${r.exam.total} · 提示关闭</p>`:''}${q?`${q.assignmentId?'<p class="badge">教师指定补练 · '+esc(teaching.assignments.find(a=>a.id===q.assignmentId)?.concept)+'</p>':''}${q.unitId==='validation'&&q.contentRevision<2?'<p class="muted">当前原题沿用旧版验收，草稿保留；完成后可用新题验证增强边界。</p>':''}${debugJourneyMarkup(q)}${questionReferenceMarkup(q,exam)}${q.kind==='project'?`<p class="muted">真实订单练习工程。先保存文件，再运行验收。考核模式会增加健康检查与按客户筛选需求。</p><div class="file-tabs">${projectFiles.map(f=>`<button data-route-file="${f}" class="${f===filename?'active':''}">${f}</button>`).join('')}</div>`:''}${q.kind==='choice'?q.options.map((o,i)=>`<label class="check-option"><input type="radio" name="route-choice" value="${i}">${esc(o)}</label>`).join(''):`${q.kind==='predict'?`<pre class="terminal">${esc(q.code)}</pre>`:`<textarea id="route-code" class="text-field" rows="14" spellcheck="false">${esc(q.kind==='project'?project?.[filename]||'':q.code)}</textarea>`}${q.kind==='predict'?'<label class="field-label">预测输出<input id="route-answer" class="text-field"></label>':''}`}<div class="actions">${q.kind==='project'?'<button id="route-save">保存当前文件</button><button id="route-git">查看 Git 差异</button>':''}<button id="route-submit" class="primary">${exam?'确认作答，继续考核':'运行并检查'}</button>${exam?'':'<button data-route="hint">'+(q.debugTools?'提示（'+Math.min(q.debugTools.hintLevel+1,3)+'/3）':'提示')+'</button>'}</div>${q.kind==='project'?'<p id="route-project-status" role="status" tabindex="-1"></p><pre id="route-ops" class="terminal" tabindex="-1" hidden></pre><form id="route-commit-form" hidden><label><span class="field-label">提交说明</span><input id="route-commit" class="text-field" required minlength="8" maxlength="120"></label><div class="actions"><button type="submit">创建 Git 提交</button></div></form>':''}${!exam?runFeedbackMarkup(r.lab.lastResult,{locate:q.kind==='function',question:q}):''}${debugWorkbenchMarkup(q,r.lab)}${questionDetailsMarkup(q,exam)}`:'<p>可以独立探索本 Lab。训练覆盖后开放单元考核，阶段达标另有综合验证。</p>'}${!exam&&r.lab.savedDrafts.length?`<details><summary>回看此前草稿（${r.lab.savedDrafts.length}）</summary>${r.lab.savedDrafts.map(d=>'<p>'+esc(d.file||d.reason||'原题草稿')+'</p><pre class="terminal">'+esc(draftText(d))+'</pre>').join('')}</details>`:''}<details><summary>路线学习日志</summary>${r.events.slice(-20).reverse().map(e=>`<p>${esc(e.kind)} · ${esc(e.unitId||e.stage||'')} · ${esc(e.at)}</p>`).join('')}</details><p class="muted">本路线定义初级工程训练范围，不作就业保证；完整数据库、部署与多人协作仍属于后续训练。</p></div></section></div>`;
  const draftInExam=exam&&q&&['function','predict','choice'].includes(q.kind);
  const errorBox=host.querySelector('#route-error');
  errorBox.insertAdjacentHTML('afterend',
   '<section data-pending-exam-answer class="callout amber" hidden><p>上次作答尚待确认。</p><div class="actions">'+
   '<button type="button" data-recover-exam-answer>恢复上次提交</button>'+
   '<button type="button" data-forget-exam-answer>移除此待确认请求</button></div></section>'+
   (draftInExam?'<div><p data-exam-draft-status role="status"></p><button type="button" data-exam-draft-retry hidden>重试同步</button></div>'+
   '<section data-exam-draft-conflict class="callout amber" hidden><details><summary>比较两份考核草稿</summary>'+
   '<div class="club-draft-sides"><div><strong>服务端版本</strong><pre class="terminal" data-exam-server></pre></div>'+
   '<div><strong>当前窗口版本</strong><pre class="terminal" data-exam-local></pre></div></div></details>'+
   '<div class="actions"><button type="button" data-exam-choice="server">采用服务端版本</button>'+
   '<button type="button" data-exam-choice="local">保留当前窗口版本</button></div></section>':''));
  showPendingExamAnswer();
  host.querySelector('[data-recover-exam-answer]').onclick=()=>request('exam-answer-recover');
  host.querySelector('[data-forget-exam-answer]').onclick=()=>{
   if(busy)return;
   pendingExamAnswer.set(null);showPendingExamAnswer();
  };
  if (q&&!draftInExam) {
   const key = draftKey(q);
   const saved = latestDraft(r.lab.draft?.questionId === q.id ? r.lab.draft : null, readDraft(key, Boolean(q.assignmentId))) || {};
   const input = host.querySelector('#route-code');
   const answer = host.querySelector('#route-answer');
   const testArgs = host.querySelector('#debug-test-args');
   const testExpected = host.querySelector('#debug-test-expected');
   if (q.kind === 'project') showProjectFile();
   else if (input && saved.code !== undefined) input.value = saved.code;
   if (answer && saved.answer !== undefined) answer.value = saved.answer;
   if (testArgs && saved.testArgs != null) testArgs.value = saved.testArgs;
   if (testExpected && saved.testExpected != null) testExpected.value = saved.testExpected;
   for (const choice of host.querySelectorAll('[name=route-choice]')) choice.checked = choice.value === saved.answer;

   function recordDraft() {
    clearTimeout(timer);
    host.querySelector('.auto-next')?.remove();
    const file = q.kind === 'project' ? filename : null;
    projectConflict = null;
    const value = {
     at:Date.now(),
     file,
     baseRevision:q.assignmentId ? (assignmentConflict ? assignmentConflict.browser.baseRevision :
      (file ? current.lab.projectDrafts?.[file] : current.lab.draft)?.revision ?? null) : undefined,
     baseCode:file ? project[file] : null,
     code:input?.value,
     testArgs:testArgs?.value,
     testExpected:testExpected?.value,
     answer:answer?.value ?? host.querySelector('[name=route-choice]:checked')?.value
    };
    try {
     (q.assignmentId ? sessionStorage : localStorage).setItem(file ? key + ':' + file : key, JSON.stringify(value));
     if (file) localStorage.setItem(key + ':active-file', JSON.stringify({at:value.at, file}));
    } catch {
     host.querySelector('#route-error').textContent = '浏览器草稿保存不可用，请先备份代码。';
    }
    clearTimeout(draftTimer);
    if (!busy) draftTimer = setTimeout(() => persistDraft().catch(error => {
     if (attached()) host.querySelector('#route-error').textContent = '草稿保存失败：' + error.message;
    }), 500);
   }
   for (const control of [testArgs, testExpected, input, answer]) control?.addEventListener('input', recordDraft);
   for (const choice of host.querySelectorAll('[name=route-choice]')) choice.addEventListener('change', recordDraft);
   if (q.assignmentId) {
    const file = q.kind === 'project' ? filename : null;
    const local = readDraft(key + (file ? ':' + file : ''), true);
    const server = file ? r.lab.projectDrafts?.[file] : r.lab.draft;
    if (local && Object.hasOwn(local,'baseRevision') && local.baseRevision !== (server?.revision ?? null) &&
        ['code','answer','testArgs','testExpected'].some(field => (local[field] ?? '') !== (server?.[field] ?? ''))) {
     showAssignmentConflict(server, local);
    }
   }
  }
  if(draftInExam){
   const key=draftKey(q);
   const legacy=readDraft(key);
   examDraft=bindExamDraft(host,{exam:r.exam,question:q,server:remoteExamDraft,key:key+':exam:'+r.exam.id,legacy,
    onWrite:()=>editor?.refresh()});
   if(legacy&&examDraft.migrated)try {localStorage.removeItem(key);} catch {}
  }
  editor=bindCodeEditor(document.querySelector('#route-code'));disposeFeedback=bindRunFeedback(host,document.querySelector('#route-code'),editor,exam?null:r.lab.lastResult);
  if(q)disposeDebug=bindDebugWorkbench(host,q,r.lab,request,editor);
  document.querySelectorAll('[data-teacher-practice]').forEach(b=>b.onclick=()=>request('teacher-practice',{assignmentId:b.dataset.teacherPractice}));
  document.querySelectorAll('[data-route]').forEach(b=>b.onclick=async()=>{const action=b.dataset.route;const ready=await request(action,action==='practice'?{labId:current.lab.id}:{});if(action==='diagnostic-skip')await startAvailablePractice(ready);});
  for(const button of host.querySelectorAll('[data-retention-practice]'))button.onclick=async()=>{
   if(await request('retention-practice-open',{skill:button.dataset.retentionPractice})){
    host.querySelector('[data-retention-form] textarea,[data-retention-form] input')?.focus();
   }
  };
  const retentionForm=host.querySelector('[data-retention-form]');
  if(retentionForm)retentionForm.onsubmit=event=>{
   event.preventDefault();
   const data=new FormData(retentionForm);
   request('retention-practice-check',{questionId:r.retentionPractice.question.id,
    code:data.get('code')??undefined,answer:data.get('answer')??undefined});
  };
  document.querySelectorAll('[data-learning-mode]').forEach(b=>b.onclick=()=>request('select',{labId:current.lab.id,entry:b.dataset.learningMode}));
  document.querySelector('[data-copy-lab]')?.addEventListener('click',async()=>{const output=document.querySelector('#lab-share-status'),url=new URL('/?lab='+encodeURIComponent(current.lab.id),location.origin).href;try{await navigator.clipboard.writeText(url);output.textContent='链接已复制，可收藏或分享。';}catch{output.innerHTML='<label>本关链接<input class="text-field" readonly value="'+esc(url)+'"></label>';output.querySelector('input').select();}});
  document.querySelector('[data-follow-route]')?.addEventListener('click',async()=>{const next=current.lab.completed?current.labs.find(l=>!l.legacy&&l.unitId===current.selected&&!u.trained.includes(l.variant)):null;const ready=await request('select',{labId:next?.id||current.lab.id,entry:'recommended'});if(next&&current.lab.entry.status==='ready')await startAvailablePractice(ready);});
  document.querySelector('[data-verified-next]')?.addEventListener('click',async()=>{const selected=current.units.find(u=>u.id===current.selected),stage=selected.stage;const stageReady=!current.stages[stage]?.passed&&current.units.filter(u=>u.stage===stage).every(u=>u.passed);if(stageReady){await request('stage-exam',{stage});return;}const index=current.units.indexOf(selected);const next=current.units.slice(index+1).find(u=>!u.passed)||current.units.find(u=>!u.passed);if(next){await startAvailablePractice(await request('select',{unitId:next.id,entry:'recommended'}));}else document.querySelector('[data-view=evidence]')?.click();});
  document.querySelectorAll('[data-lab-open]').forEach(b=>b.onclick=()=>request('select',{labId:b.dataset.labOpen,entry:b.dataset.entry||'direct'}));
  const dq=current.lab.entry.question;
  if(dq){const key=(accountSession.enabled?accountSession.principal.id+':':'')+'devlabs-diagnostic:'+dq.id;let saved=localStorage.getItem(key)||'';const input=document.querySelector('#diagnostic-answer');if(input){input.value=saved;input.oninput=()=>localStorage.setItem(key,input.value);}document.querySelectorAll('[name=diagnostic-choice]').forEach(el=>{el.checked=el.value===saved;el.onchange=()=>localStorage.setItem(key,el.value);});document.querySelector('#diagnostic-submit').onclick=()=>{const answer=input?.value??document.querySelector('[name=diagnostic-choice]:checked')?.value;if(answer==null||!answer.trim()){document.querySelector('#route-error').textContent='请先填写诊断答案，或选择跳过。';return;}request('diagnostic-answer',{questionId:dq.id,answer});};}
  document.querySelectorAll('[data-route-select]').forEach(b=>b.onclick=()=>request('select',{unitId:b.dataset.routeSelect}));
  disposeReference=bindQuestionReference(host,()=>{const questionId=current.question?.id;if(!questionId||exam)return;const write=async()=>{const r=await apiFetch('/api/route',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'knowledge',questionId})});const data=await r.json();if(!r.ok)throw new Error(data.error);if(attached()&&current.question?.id===questionId)current.events=data.route.events;};draftQueue=draftQueue.catch(()=>{}).then(write);draftQueue.catch(e=>{if(attached())document.querySelector('#route-error').textContent='查阅记录未保存：'+e.message;});});
  for(const button of host.querySelectorAll('[data-feedback-action]'))button.onclick=()=>{
   const action=button.dataset.feedbackAction;
   if(action==='knowledge'||action==='reference'){
    (host.querySelector(action==='knowledge'?'#knowledge-open':'#context-open')||host.querySelector('#route-code'))?.click();
    return;
   }
   const target=host.querySelector(action==='counterexample'?'#debug-test-args':'#route-code,#route-answer,[name="route-choice"]:checked,[name="route-choice"]');
   target?.focus();
   target?.scrollIntoView({block:'nearest'});
  };
  disposeStageHints=bindStageExamHints(host,stage=>request('stage-exam',{stage}));
  for (const tab of host.querySelectorAll('[data-route-file]')) {
   tab.classList.toggle('active', tab.dataset.routeFile === filename);
   tab.onclick = () => routeAction(async () => {
    if (tab.dataset.routeFile === filename) return;
    await persistDraft();
    const preservedFile = await saveFile({allowConflict:canLeaveProjectDraft()});
    filename = tab.dataset.routeFile;
    showProjectFile();
    editor?.clear();
    try { localStorage.setItem(draftKey(q) + ':active-file', JSON.stringify({at:Date.now(), file:filename})); }
    catch {}
    await persistDraft();
    for (const button of host.querySelectorAll('[data-route-file]')) {
     button.classList.toggle('active', button.dataset.routeFile === filename);
    }
    if (preservedFile) projectStatus().textContent = preservedFile + ' 已在别处更新，原草稿已保存。';
   });
  }
  const submit=document.querySelector('#route-submit');if(submit)submit.onclick=async()=>{try{if(q.debugTools&&!q.debugTools.hasCounterexample){const panel=document.querySelector('.debug-test-editor');if(panel)panel.open=true;document.querySelector('#debug-test-error').textContent='先试运行一个预期正确、能暴露初始缺陷的反例。';document.querySelector('#debug-test-args').focus();return;}const answer=q.kind==='choice'?document.querySelector('[name=route-choice]:checked')?.value:document.querySelector('#route-answer')?.value;if(['predict','choice'].includes(q.kind)&&answer==null||q.kind==='predict'&&!answer.trim()){document.querySelector('#route-error').textContent='请先填写答案';return;}await request('answer',{questionId:q.id,answer,code:document.querySelector('#route-code')?.value});}catch(e){document.querySelector('#route-error').textContent=e.message;}};
  const save = host.querySelector('#route-save');
  if (save) save.onclick = () => routeAction(async () => {
   await persistDraft();
   await saveFile();
   projectStatus().textContent = '文件已保存';
  });
  const diffButton = host.querySelector('#route-git');
  if (diffButton) {
   const box = host.querySelector('#route-ops');
   const commitForm = host.querySelector('#route-commit-form');
   let revision;

   async function gitRequest(body) {
    const response = await apiFetch('/api/git', {
     method:'POST',
     headers:{'content-type':'application/json'},
     body:JSON.stringify(body)
    });
    const result = await response.json();
    if (response.status === 409) {
     revision = null;
     commitForm.hidden = true;
     box.textContent = result.error;
    }
    if (!response.ok) throw new Error(result.error);
    if (result.code !== 0) throw new Error(result.output || 'Git 操作失败');
    return result;
   }

   diffButton.onclick = () => routeAction(async () => {
    await persistDraft();
    await saveFile();
    const difference = await gitRequest({action:'diff'});
    revision = difference.revision;
    box.hidden = false;
    box.textContent = difference.output || '没有待提交的工程文件改动。';
    commitForm.hidden = !revision;
    box.focus();
   });
   host.querySelector('#route-code').addEventListener('input', () => {
    if (!revision) return;
    revision = null;
    box.textContent = '文件已编辑，请重新查看 Git 差异。';
    commitForm.hidden = true;
   });
   commitForm.onsubmit = event => {
    event.preventDefault();
    if (!revision) return;
    routeAction(async () => {
     const message = host.querySelector('#route-commit').value;
     const commit = await gitRequest({action:'commit', message, revision});
     revision = null;
     box.textContent = commit.output;
     commitForm.reset();
     commitForm.hidden = true;
     box.focus();
    });
   };
  }
 }
 async function restore() {
  const pending=Boolean(pendingExamAnswer.current);
  if (!await request('resume') || !attached()) return;
  if(pending&&!pendingExamAnswer.current)return;
  if(resumeExamId){
   if(current.exam?.id===resumeExamId&&current.exam.paused&&!current.exam.finished){
    await request('exam-resume',{examId:resumeExamId});
   }
   return;
  }
  if(retentionTarget){
   const target=retentionTarget;
   retentionTarget=null;
   if((!current.exam||current.exam.finished)&&current.units.some(unit=>unit.id===target&&unit.retention)){
    if(current.selected!==target&&!await request('select',{unitId:target}))return;
    host.querySelector('#route-retention')?.focus();
    return;
   }
  }
  if (assignmentId) return request('teacher-practice', { assignmentId });
  if (labId && current.lab.id !== labId) return request('select', { labId });
  if (!current.lab.completed && !(current.exam && !current.exam.finished && !current.exam.paused)) {
   await startAvailablePractice(true);
  }
 }
 host.querySelector('#route-retry').onclick = restore;
 restore();
 return {async beforeLeave(){if(busy)throw new Error('当前操作正在保存，请稍后切换。');clearTimeout(timer);clearTimeout(draftTimer);await persistDraft();await examDraft?.flush();host?.querySelector('.auto-next')?.remove();if(project&&host.querySelector('#route-code'))await saveFile({allowConflict:canLeaveProjectDraft()});},dispose(){disposed=true;disposeStageHints();disposeReference();disposeFeedback();disposeDebug();examDraft?.dispose();editor?.dispose();editor=null;clearTimeout(timer);clearTimeout(draftTimer);}};
}
