import {escape} from './learning-extras.js';

export function guidedPracticeMarkup(id,title) {
  return `<details data-guided-practice="${escape(id)}"><summary>可选小练习 · ${escape(title)}</summary>
    <div data-guided-body><p role="status">打开后选择一种情况。</p></div></details>`;
}

export function bindGuidedPractice(root,post) {
  const details=root.querySelector('[data-guided-practice]');
  if (!details) return;
  const body=details.querySelector('[data-guided-body]');
  const exercise=details.dataset.guidedPractice;
  let busy=false,loaded=false;
  const request=(action,fields)=>post('/api/guided-practice',{action,exercise,...fields});
  details.addEventListener('input',event=>event.stopPropagation());

  function draw(model) {
    body.innerHTML=`<p>${escape(model.brief)}</p><form class="club-fields">
      <label class="field-label">选择情况<select class="text-field" data-scenario>
        ${model.cases.map(item=>`<option value="${escape(item.id)}">${escape(item.label)}</option>`).join('')}
      </select></label>
      <label class="field-label">${model.options?'你的预测':'预测库存'}${model.options?
        `<select class="text-field" data-prediction required><option value="">请选择</option>
          ${model.options.map(option=>`<option value="${escape(option)}">${escape(option)}</option>`).join('')}</select>`:
        '<input type="number" step="1" min="0" required class="text-field" data-prediction>'}</label>
      <button>运行小练习</button><div data-guided-result aria-live="polite"></div></form>`;
    const form=body.querySelector('form');
    const scenario=form.querySelector('[data-scenario]');
    const prediction=form.querySelector('[data-prediction]');
    const output=form.querySelector('[data-guided-result]');
    const controls=[...form.querySelectorAll('select,input,button')];
    scenario.onchange=()=>{prediction.value='';output.textContent='';};
    prediction.oninput=()=>{output.textContent='';};
    form.onsubmit=async event=>{
      event.preventDefault();
      if (busy) return;
      busy=true;
      controls.forEach(control=>{control.disabled=true;});
      try {
        const result=await request('run',{caseId:scenario.value,prediction:model.options?prediction.value:Number(prediction.value)});
        output.innerHTML=`<p>你的预测 ${escape(result.prediction)} · 按规则应得到 ${escape(result.expected)} · 样例实际得到 ${escape(result.actual)}</p>
          <p>${escape(result.detail)}</p>`;
      } catch(error) {
        output.textContent=error.message;
      } finally {
        busy=false;
        controls.forEach(control=>{control.disabled=false;});
      }
    };
  }

  async function load() {
    if (!details.open||busy||loaded) return;
    busy=true;
    try {
      draw(await request('open'));
      loaded=true;
    } catch (error) {
      body.innerHTML=`<p role="alert">${escape(error.message)}</p><button type="button">重试</button>`;
      body.querySelector('button').onclick=load;
    } finally {busy=false;}
  }
  details.addEventListener('toggle',load);
}
