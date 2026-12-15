import {apiFetch} from './account-api.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);

export async function showOnlineWorkbench(root,principal,nextPractice) {
  root.innerHTML=`<main class="account-page">
    <div class="intro"><div><h1>学生工作台</h1><p>${esc(principal.name)}，先预测，再用例子验证你的判断。</p></div></div>
    <nav class="actions" aria-label="工作台导航">
      <a href="/?account=1">我的账号</a><a href="/workbench">公开体验</a><a href="/workbench#local-start">在本机开始完整练习</a>
    </nav>
    <p>在线练习使用固定示例，作答记录会保存至你的账号。编写和运行自己的代码请使用本机工作台。</p>
    <div id="online-exercises"><p role="status">正在读取练习…</p></div>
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
    const {exercises,attempts}=await request();
    exercisesRoot.innerHTML=exercises.map(exercise=>`<section class="panel below-body online-exercise">
      <h2 tabindex="-1">${esc(exercise.title)}</h2><p>${esc(exercise.brief)}</p>
      <form class="account-form" data-exercise="${esc(exercise.id)}">
        <label>选择情景<select class="text-field" name="caseId">${exercise.cases.map(item=>`<option value="${esc(item.id)}">${esc(item.label)}</option>`).join('')}</select></label>
        <label>你的预测${exercise.options?`<select class="text-field" name="prediction" required><option value="">请选择</option>${exercise.options.map(option=>`<option value="${esc(option)}">${esc(option)}</option>`).join('')}</select>`:
          '<input class="text-field" name="prediction" type="number" min="0" step="1" required>'}</label>
        <button class="primary">核对结果</button>
      </form>
      <div class="callout" data-result hidden><p role="status"></p></div>
      <p class="muted" data-progress></p>
    </section>`).join('');
    for(const exercise of exercises){
      const form=exercisesRoot.querySelector('[data-exercise="'+exercise.id+'"]');
      const block=form.closest('section');
      const outcome=block.querySelector('[data-result]');
      const status=outcome.querySelector('[role=status]');
      const progress=block.querySelector('[data-progress]');
      let saved=attempts.filter(item=>item.exercise===exercise.id);
      function show(record,fresh=false){
        progress.textContent=`已核对 ${saved.length}/${exercise.cases.length} 种情景`;
        outcome.hidden=!record;
        if(!record)return;
        const passed=record.prediction===record.expected;
        outcome.classList.toggle('amber',!passed);
        status.textContent=`${fresh?'':'上次作答。'}${passed?'✓ 预测正确。':'× 预测需调整。'}按规则应为「${record.expected}」，示例实际得到「${record.actual}」。${record.detail}`;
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
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'start'});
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
