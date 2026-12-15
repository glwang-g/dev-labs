import {apiFetch} from './account-api.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

function focusQuestion(question) {
  question.focus({preventScroll:true});
  question.scrollIntoView({block:'start'});
}

export async function showOnlineWorkbench(root,principal,nextPractice) {
  root.innerHTML=`<main class="account-page">
    <div class="intro"><div><h1>学生工作台</h1><p>${esc(principal.name)}，先按规则判断，再对照程序的实际输出。</p></div></div>
    <nav class="actions" aria-label="工作台导航">
      <a href="/?account=1">我的账号</a>
      <a href="#local-club-start">本机练习启动说明</a>
    </nav>
    <p>在线练习的作答记录会保存至你的账号。</p>
    <section class="panel below-body" id="online-practice-finished" hidden>
      <h2 tabindex="-1">在线小关已完成</h2>
      <p>下一关是「修好社团报名工具」。在本机复现最后一个名额的错误，修改报名规则，再用最后一个名额和满员两种情景验证修复。</p>
      <a href="#local-club-start">查看本机启动步骤</a>
    </section>
    <div id="online-exercises"><p role="status">正在读取练习…</p></div>
    <details class="panel below-body online-example">
      <summary>本机练习启动说明</summary>
      <div id="local-club-start" tabindex="-1">
        <p>需要 Node.js 25.8 或以上及 Git。如果已下载 DevLabs，在项目目录运行 <code>npm start</code>。首次使用，请在终端运行下面三行。</p>
        <pre><code>git clone https://github.com/glwang-g/dev-labs.git
cd dev-labs
npm start</code></pre>
        <p>服务启动后，打开<a href="http://127.0.0.1:4317/">本机工作台</a>，在「社团报名项目」点「试一次：小林报名」。</p>
      </div>
    </details>
  </main>`;
  const exercisesRoot=root.querySelector('#online-exercises');
  const finish=root.querySelector('#online-practice-finished');
  async function request(body) {
    const response=await apiFetch('/api/online-practice',body?{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)
    }:undefined);
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'暂时无法访问练习。');
    return result;
  }
  async function load() {
    const {language,area,exercises,attempts,progress}=await request();
    function showFinish(){
      finish.hidden=!(exercises.length&&exercises.every(exercise=>progress[exercise.id].passed));
    }
    showFinish();
    exercisesRoot.innerHTML=`<h2>${esc(language)} · ${esc(area)}</h2>`+exercises.map(exercise=>`<section class="panel below-body online-exercise">
      <h2 tabindex="-1">${esc(exercise.title)}</h2><p>${esc(exercise.brief)}</p>
      <p><strong>知识点</strong> ${esc(exercise.concept)}</p>
      <p><strong>通过条件</strong> 按规则答对下列全部情景。</p>
      ${exercise.exampleSource?`<details class="online-example">
        <summary>查看示例代码</summary>
        <pre tabindex="0" aria-label="${esc(exercise.title)}的示例代码"><code>${esc(exercise.exampleSource)}</code></pre>
      </details>`:''}
      <form class="account-form" data-exercise="${esc(exercise.id)}">
        <label>选择情景<select class="text-field" name="caseId">${exercise.cases.map(item=>`<option value="${esc(item.id)}">${esc(item.label)}</option>`).join('')}</select></label>
        <label>按规则，结果应该是什么？${exercise.options?`<select class="text-field" name="prediction" required><option value="">请选择</option>${exercise.options.map(option=>`<option value="${esc(option)}">${esc(option)}</option>`).join('')}</select>`:
          '<input class="text-field" name="prediction" type="number" min="0" step="1" required>'}</label>
        <button class="primary">运行示例，查看实际输出</button>
      </form>
      <div class="callout" data-result hidden><p role="status"></p></div>
      <div data-completion>
        <p data-progress role="status"></p>
        <ul data-cases></ul>
        <p data-takeaway hidden></p>
        <button type="button" data-next hidden></button>
      </div>
    </section>`).join('');
    for(const exercise of exercises){
      const form=exercisesRoot.querySelector('[data-exercise="'+exercise.id+'"]');
      const block=form.closest('section');
      const outcome=block.querySelector('[data-result]');
      const status=outcome.querySelector('[role=status]');
      const progressNote=block.querySelector('[data-progress]');
      const caseList=block.querySelector('[data-cases]');
      const takeaway=block.querySelector('[data-takeaway]');
      const nextButton=block.querySelector('[data-next]');
      let saved=attempts.filter(item=>item.exercise===exercise.id);
      let completion=progress[exercise.id];
      function showProgress(){
        const passedCount=completion.cases.filter(item=>item.status==='passed').length;
        progressNote.textContent=completion.passed?'✓ 本题已通过':`已通过 ${passedCount}/${exercise.cases.length} 种情景`;
        caseList.replaceChildren(...exercise.cases.map((scenario,index)=>{
          const item=document.createElement('li');
          const state=completion.cases[index].status;
          item.textContent=`${scenario.label} · ${state==='passed'?'已通过':state==='retry'?'待重试':'待作答'}`;
          return item;
        }));
        takeaway.hidden=!completion.passed;
        takeaway.textContent=completion.takeaway||'';
        const remaining=completion.cases.find(item=>item.status!=='passed');
        const nextHeading=block.nextElementSibling?.querySelector('h2');
        const otherScenario=remaining&&remaining.id!==form.elements.caseId.value;
        const nextStep=finish.hidden?nextHeading:finish.querySelector('h2');
        nextButton.hidden=!(otherScenario||completion.passed&&nextStep);
        nextButton.textContent=completion.passed?(finish.hidden?'继续下一题':'查看下一关'):'完成另一个情景';
        nextButton.onclick=()=>{
          if(completion.passed){focusQuestion(nextStep);return;}
          form.elements.caseId.value=remaining.id;
          restore();
          form.elements.prediction.focus();
        };
      }
      function show(record,fresh=false){
        showProgress();
        outcome.hidden=!record;
        if(!record)return;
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
        show(record);
      }
      restore();
      form.elements.caseId.addEventListener('change',restore);
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        const values=Object.fromEntries(new FormData(form));
        const button=form.querySelector('button');
        button.disabled=true;
        try {
          const result=await request({exercise:exercise.id,caseId:values.caseId,
            prediction:exercise.options?values.prediction:Number(values.prediction)});
          saved=result.attempts.filter(item=>item.exercise===exercise.id);
          completion=result.progress;
          progress[exercise.id]=completion;
          showFinish();
          if(form.elements.caseId.value===values.caseId)show(result.attempt,true);
          else restore();
        } catch(error){
          outcome.hidden=false;
          outcome.classList.add('amber');
          status.textContent=error.message;
        } finally {button.disabled=false;}
      });
    }
    if(nextPractice&&exercises.some(item=>item.id===nextPractice)){
      const heading=exercisesRoot.querySelector('[data-exercise="'+nextPractice+'"]').closest('section').querySelector('h2');
      focusQuestion(heading);
    }
  }
  try {await load();}
  catch(error){
    exercisesRoot.textContent=error.message+' ';
    const retry=document.createElement('button');
    retry.type='button';
    retry.textContent='重新加载练习';
    retry.onclick=()=>showOnlineWorkbench(root,principal,nextPractice);
    exercisesRoot.append(retry);
  }
}
