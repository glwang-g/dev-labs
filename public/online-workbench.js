import {apiFetch} from './account-api.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

function focusQuestion(question) {
  question.focus({preventScroll:true});
  question.scrollIntoView({block:'start'});
}

export async function showOnlineWorkbench(root,principal,nextPractice,rustPi=false) {
  root.innerHTML=`<main class="account-page">
    <div class="intro"><div><h1>学生工作台</h1><p>${esc(principal.name)}，先按规则判断，再对照程序的实际输出。</p></div></div>
    <nav class="actions" aria-label="工作台导航">
      ${rustPi?'<strong aria-current="page">JavaScript 关卡</strong><a class="button-link" href="/?view=rust-pi">Rust × Pi 学习路线</a>':''}
      ${rustPi?'<a href="/?view=courses">我的课程</a>':''}
      <a href="/?account=1">我的账号</a>
    </nav>
    <p>在线练习的作答记录会保存至你的账号。</p>
    <div id="online-exercises"><p role="status">正在读取练习…</p></div>
    <footer>
      <button type="button" class="local-help-trigger" id="local-club-start" popovertarget="online-local-help">本机使用说明</button>
      <aside popover id="online-local-help" class="local-help" aria-labelledby="online-local-title">
        <h2 id="online-local-title">本机使用</h2>
        <p>在线练习在浏览器里完成。离线教学或调试项目时，可以在本机启动 Knowvia。</p>
        <div class="actions local-help-actions">
          <a href="https://github.com/glwang-g/dev-labs#启动" target="_blank" rel="noreferrer">查看启动文档</a>
          <button type="button" popovertarget="online-local-help" popovertargetaction="hide">关闭</button>
        </div>
      </aside>
    </footer>
  </main>`;
  const exercisesRoot=root.querySelector('#online-exercises');
  async function request(body) {
    const response=await apiFetch('/api/online-practice',body?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)
    }:undefined);
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'暂时无法访问练习。');
    return result;
  }
  async function load() {
    const {language,area,exercises,attempts,progress,repairId}=await request();
    const smallExercises=exercises.filter(exercise=>exercise.id!==repairId);
    exercisesRoot.innerHTML=`<nav class="panel below-body" aria-labelledby="online-levels-title">
      <h2 id="online-levels-title" tabindex="-1">${esc(language)} · ${esc(area)}选关</h2>
      <div class="actions online-levels">${exercises.map(exercise=>`<button type="button" data-level="${esc(exercise.id)}">${esc(exercise.title)} <span></span></button>`).join('')}</div>
      <p data-levels-finished hidden>所有在线关卡已通过。请选择一关回看作答。</p>
    </nav>`+exercises.map(exercise=>{
      const repair=exercise.id===repairId;
      return `<section class="panel below-body online-exercise" hidden>
      <h2 tabindex="-1">${esc(exercise.title)}</h2><p>${esc(exercise.brief)}</p>
      <p><strong>知识点</strong> ${esc(exercise.concept)}</p>
      <p><strong>通过条件</strong> ${repair?'同一次修改通过全部三组测试。':'按规则答对下列全部情景。'}</p>
      ${exercise.exampleSource?`<details class="online-example">
        <summary>${repair?'查看待修复的原始代码':'查看示例代码'}</summary>
        <pre tabindex="0" aria-label="${esc(exercise.title)}的示例代码"><code>${esc(exercise.exampleSource)}</code></pre>
      </details>`:''}
      <form class="account-form" data-exercise="${esc(exercise.id)}">
        ${repair?`<input type="hidden" name="caseId" value="${esc(exercise.cases[0].id)}">
        <label>比较符号<select class="text-field" name="prediction" required><option value="">请选择</option>${exercise.options.map(option=>`<option value="${esc(option)}">${esc(option)}</option>`).join('')}</select></label>
        <p><code>event.confirmed.length + 1 <span data-operator>&lt;</span> event.capacity</code></p>
        <button class="primary">运行三组测试</button>`:`
        <label>选择情景<select class="text-field" name="caseId">${exercise.cases.map(item=>`<option value="${esc(item.id)}">${esc(item.label)}</option>`).join('')}</select></label>
        <label>按规则，结果应该是什么？${exercise.options?`<select class="text-field" name="prediction" required><option value="">请选择</option>${exercise.options.map(option=>`<option value="${esc(option)}">${esc(option)}</option>`).join('')}</select>`:
          '<input class="text-field" name="prediction" type="number" min="0" step="1" required>'}</label>
        <button class="primary">运行示例，查看实际输出</button>`}
      </form>
      <div class="callout" data-result hidden><p role="status"></p></div>
      <div data-completion>
        <p data-progress role="status"></p>
        <ul data-cases></ul>
        <p data-takeaway hidden></p>
        <button type="button" data-next hidden></button>
      </div>
    </section>`;
    }).join('');
    const levelHeading=exercisesRoot.querySelector('#online-levels-title');
    const levelButtons=exercisesRoot.querySelectorAll('[data-level]');
    const sections=new Map();
    let activeId=null;
    const unlocked=id=>id!==repairId||smallExercises.every(exercise=>progress[exercise.id].passed);
    const nextLevel=()=>exercises.find(exercise=>unlocked(exercise.id)&&!progress[exercise.id].passed);
    function renderLevels(){
      for(const button of levelButtons){
        const id=button.dataset.level;
        button.disabled=!unlocked(id);
        button.setAttribute('aria-pressed',String(id===activeId));
        button.querySelector('span').textContent=button.disabled?'· 待解锁':progress[id].passed?'· 已通过':'';
      }
      exercisesRoot.querySelector('[data-levels-finished]').hidden=Boolean(nextLevel());
      for(const [id,section] of sections){
        section.hidden=id!==activeId;
        if(progress[id].passed)section.querySelector('[data-next]').textContent=nextLevel()?'进入下一关':'返回选关';
      }
    }
    function openLevel(id, moveFocus=true){
      activeId=id??null;
      renderLevels();
      if(moveFocus)focusQuestion(sections.get(activeId)?.querySelector('h2')??levelHeading);
    }
    for(const button of levelButtons)button.addEventListener('click',()=>openLevel(button.dataset.level));
    for(const exercise of exercises){
      const form=exercisesRoot.querySelector('[data-exercise="'+exercise.id+'"]');
      const block=form.closest('section');
      sections.set(exercise.id,block);
      const runButton=form.querySelector('button');
      const outcome=block.querySelector('[data-result]');
      const status=outcome.querySelector('[role=status]');
      const progressNote=block.querySelector('[data-progress]');
      const caseList=block.querySelector('[data-cases]');
      const takeaway=block.querySelector('[data-takeaway]');
      const nextButton=block.querySelector('[data-next]');
      const repair=exercise.id===repairId;
      const operator=form.querySelector('[data-operator]');
      let saved=attempts.filter(item=>item.exercise===exercise.id);
      let completion=progress[exercise.id];
      function showNextStep(){
        if(completion.passed){
          nextButton.hidden=false;
          nextButton.textContent=nextLevel()?'进入下一关':'返回选关';
          return;
        }
        if(repair)return;
        const remaining=completion.cases.find(item=>item.status!=='passed'&&item.id!==form.elements.caseId.value);
        nextButton.hidden=!remaining;
        nextButton.textContent='完成另一个情景';
      }
      nextButton.addEventListener('click',()=>{
        if(completion.passed){openLevel(nextLevel()?.id);return;}
        const remaining=completion.cases.find(item=>item.status!=='passed'&&item.id!==form.elements.caseId.value);
        if(!remaining)return;
        form.elements.caseId.value=remaining.id;
        restore();
        form.elements.prediction.focus();
      });
      function showProgress(){
        const passedCount=completion.cases.filter(item=>item.status==='passed').length;
        progressNote.textContent=completion.passed?'✓ 本题已通过':repair?'':'已通过 '+passedCount+'/'+exercise.cases.length+' 种情景';
        caseList.hidden=repair;
        caseList.replaceChildren(...exercise.cases.map((scenario,index)=>{
          const item=document.createElement('li');
          const state=completion.cases[index].status;
          item.textContent=`${scenario.label} · ${state==='passed'?'已通过':state==='retry'?'待重试':'待作答'}`;
          return item;
        }));
        takeaway.hidden=!completion.passed;
        takeaway.textContent=completion.takeaway||'';
        form.elements.prediction.disabled=completion.passed;
        runButton.hidden=completion.passed;
        showNextStep();
      }
      function show(record,fresh=false){
        showProgress();
        outcome.hidden=!record;
        if(!record)return;
        if(repair){
          outcome.classList.toggle('amber',!record.passed);
          const verdict=document.createElement('strong');
          verdict.textContent=record.passed?'✓ 三组测试全部通过':'× 修复还有测试未通过';
          status.replaceChildren(verdict,document.createElement('br'),`测试使用的比较符号是 ${record.prediction}。`);
          for(const check of record.checks){
            const result=check.actual===check.expected?'通过':'失败';
            status.append(document.createElement('br'),`${result} · ${check.label}，预期${check.expected}，实际${check.actual}。`);
          }
          return;
        }
        const passed=record.prediction===record.expected;
        const programMatches=record.actual===record.expected;
        const lists=record.actualLists;
        outcome.classList.toggle('amber',!passed);
        const verdict=document.createElement('strong');
        verdict.textContent=`${fresh?'':'上次作答 · '}${passed?'✓ 你的答案符合规则':'× 答案有误'}`;
        status.replaceChildren(
          verdict, document.createElement('br'),
          `你的答案是「${record.prediction}」，按规则应是「${record.expected}」。`, document.createElement('br'),
          lists?'示例程序返回的名单':`示例程序输出「${record.actual}」。`, document.createElement('br')
        );
        if(lists){
          status.append(
            `正式名单：${lists.confirmed.join('、')||'（空）'}`, document.createElement('br'),
            `候补名单：${lists.waiting.join('、')||'（空）'}`, document.createElement('br')
          );
        }
        status.append(programMatches?'程序结果符合规则。':'程序结果违反了规则。',' ',record.detail);
      }
      function restore(){
        const record=saved.find(item=>item.scenario===form.elements.caseId.value);
        form.elements.prediction.value=record?.prediction??'';
        if(operator)operator.textContent=form.elements.prediction.value||'<';
        show(record);
      }
      const unfinishedScenario=completion.cases.find(item=>item.status!=='passed');
      if(unfinishedScenario)form.elements.caseId.value=unfinishedScenario.id;
      restore();
      if(operator)form.elements.prediction.addEventListener('change',()=>{
        operator.textContent=form.elements.prediction.value||'<';
        outcome.hidden=true;
      });
      form.elements.caseId.addEventListener('change',restore);
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        if(completion.passed)return;
        const values=Object.fromEntries(new FormData(form));
        runButton.disabled=true;
        try {
          const result=await request({exercise:exercise.id,caseId:values.caseId,
            prediction:exercise.options?values.prediction:Number(values.prediction)});
          saved=result.attempts.filter(item=>item.exercise===exercise.id);
          completion=result.progress;
          progress[exercise.id]=completion;
          renderLevels();
          if(form.elements.caseId.value===values.caseId)show(result.attempt,true);
          else restore();
        } catch(error){
          outcome.hidden=false;
          outcome.classList.add('amber');
          status.textContent=error.message;
        } finally {runButton.disabled=false;}
      });
    }
    const target=nextPractice&&progress[nextPractice]&&!progress[nextPractice].passed&&unlocked(nextPractice)?nextPractice:null;
    openLevel(target??nextLevel()?.id,Boolean(target));
  }
  try {await load();}
  catch(error){
    exercisesRoot.textContent=error.message+' ';
    const retry=document.createElement('button');
    retry.type='button';
    retry.textContent='重新加载练习';
    retry.onclick=()=>showOnlineWorkbench(root,principal,nextPractice,rustPi);
    exercisesRoot.append(retry);
  }
}
