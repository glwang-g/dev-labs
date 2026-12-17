import {apiFetch} from './account-api.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const kindNames={read:'阅读',predict:'预测',code:'代码验收'};
const outcomes={passed:'代码验收通过',failed:'代码验收未通过',unavailable:'远端验收暂不可用',interrupted:'验收中断'};
const example=source=>`<details><summary>查看修复前的示例</summary><pre class="pi-log">${esc(source)}</pre></details>`;
const option=(id,label)=>`<option value="${esc(id)}">${esc(label)}</option>`;

async function request(action,fields={}) {
  const response=await apiFetch('/api/course-studio',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({action,...fields})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error);
  return result;
}

function stepContent(step,catalog,code) {
  return `<h2 tabindex="-1">${esc(step.title)}</h2>${step.text?`<p class="course-note">${esc(step.text)}</p>`:''}${
    step.kind==='read'?(step.example?example(catalog.starter):''):
    step.kind==='predict'?`${example(catalog.starter)}
      <label>${esc(catalog.question)}<select class="text-field" name="answer" required>
      <option value="">请选择消息顺序</option>${catalog.choices.map(choice=>option(choice.id,choice.label)).join('')}</select></label>`:
    `<p>${esc(catalog.codeBrief)}</p><label>src/lib.rs<textarea class="text-field" name="code" rows="16" spellcheck="false"
      autocapitalize="off" autocomplete="off">${esc(code??catalog.starter)}</textarea></label>`}`;
}

export async function showCourseStudio(app,teacher) {
  app.innerHTML=`<main class="account-page course-studio">
    <nav class="actions" aria-label="工作台导航"><a href="${teacher?'/?account=1':'/'}">${teacher?'我的学生':'学生工作台'}</a></nav>
    <h1>${teacher?'课程编排':'我的课程'}</h1>
    <p data-course-status role="status">正在加载课程…</p><div data-course-content></div>
  </main>`;
  const content=app.querySelector('[data-course-content]');
  const status=app.querySelector('[data-course-status]');
  const showStatus=message=>{status.textContent=message;};
  async function perform(task,message) {
    const form=content.querySelector('fieldset');
    if(form)form.disabled=true;
    showStatus(message);
    try {await task();}
    catch(error){showStatus(error.message);}
    finally {if(form)form.disabled=false;}
  }
  try {
    const model=await request(teacher?'teacher':'student');
    showStatus('');
    if(teacher)showTeacher(content,model,perform,showStatus);
    else showStudent(content,model,perform,showStatus);
  } catch(error) {
    showStatus(error.message);
  }
}

function showTeacher(content,initial,perform,status) {
  let model=initial,plan=structuredClone(model.plan);
  let preview=-1,editing=true,selectedStudent='';
  function readForm() {
    const form=content.querySelector('form');
    if(!form || !editing)return;
    const values=new FormData(form);
    selectedStudent=values.get('student')||selectedStudent;
    plan={title:values.get('title'),steps:plan.steps.map((step,index)=>({...step,
      title:values.get('title'+index),text:values.get('text'+index),example:values.has('example'+index)}))};
  }
  function draw() {
    const {catalog,learners,progress}=model;
    if(!editing){
      content.innerHTML=`<section class="panel below-body"><div class="actions">
        <button type="button" data-edit>返回编排</button><span>学生预览 · ${preview+1} / ${plan.steps.length}</span></div>
        ${stepContent(plan.steps[preview],catalog)}
        <div class="actions"><button type="button" data-prev ${preview===0?'disabled':''}>上一步</button>
        <button type="button" data-next ${preview+1===plan.steps.length?'disabled':''}>下一步</button></div></section>`;
      content.querySelector('[data-edit]').onclick=()=>{editing=true;draw();};
      content.querySelector('[data-prev]').onclick=()=>{preview--;draw();};
      content.querySelector('[data-next]').onclick=()=>{preview++;draw();};
      return;
    }
    content.innerHTML=`<section class="panel below-body"><form><fieldset class="course-fieldset">
      <label>课程名称<input class="text-field" name="title" value="${esc(plan.title)}" maxlength="100" required></label>
      <ol class="course-steps">${plan.steps.map((step,index)=>`<li>
        <h2>${kindNames[step.kind]}</h2>
        <label>步骤名称<input class="text-field" name="title${index}" value="${esc(step.title)}" maxlength="100" required></label>
        <label>给学生的说明<textarea class="text-field" name="text${index}" maxlength="2000" rows="2">${esc(step.text)}</textarea></label>
        ${step.kind==='read'?`<label class="course-checkbox"><input type="checkbox" name="example${index}" ${step.example?'checked':''}>附上 Rust 示例</label>`:''}
        <div class="actions"><button type="button" data-shift="-1" data-index="${index}" ${index===0?'disabled':''}>上移</button>
        <button type="button" data-shift="1" data-index="${index}" ${index===plan.steps.length-1?'disabled':''}>下移</button>
        ${step.kind==='read'?`<button type="button" data-remove="${index}">移除阅读步骤</button>`:''}</div></li>`).join('')}</ol>
      <div class="actions"><button type="button" data-add ${plan.steps.length>=8?'disabled':''}>添加阅读步骤</button>
        <button type="button" data-preview>学生预览</button><button type="submit" value="save">保存草稿</button></div>
      <label>发布给学员<select class="text-field" name="student"><option value="">选择已绑定学员</option>
        ${learners.map(student=>option(student.id,student.name)).join('')}</select></label>
      ${learners.length?'':'<p class="muted">绑定学员后可以发布课程。</p>'}
      <button class="primary" type="submit" value="publish" ${learners.length?'':'disabled'}>发布课程</button>
    </fieldset></form></section>
    <section class="panel below-body"><h2>学员进度</h2>${progress.length?progress.map(item=>`<p>
      <strong>${esc(learners.find(student=>student.id===item.student)?.name)}</strong> · ${esc(item.title)} · 第 ${item.version} 版 ·
      ${item.done}/${item.total} 步 ${item.next?'· '+esc(item.next):'· 已完成'}</p>`).join(''):'<p>课程发布后可在这里查看进度。</p>'}</section>`;
    const form=content.querySelector('form');
    form.elements.student.value=selectedStudent;
    form.onclick=event=>{
      const button=event.target.closest('button');
      if(!button || button.type==='submit')return;
      readForm();
      if(button.hasAttribute('data-preview')){editing=false;preview=0;}
      if(button.hasAttribute('data-add'))plan.steps.push({kind:'read',title:'阅读与观察',text:'',example:false});
      if(button.hasAttribute('data-remove'))plan.steps.splice(Number(button.dataset.remove),1);
      if(button.dataset.shift){
        const index=Number(button.dataset.index),target=index+Number(button.dataset.shift);
        [plan.steps[index],plan.steps[target]]=[plan.steps[target],plan.steps[index]];
      }
      draw();
    };
    form.onsubmit=event=>{
      event.preventDefault();
      readForm();
      const action=event.submitter?.value||'save';
      perform(async()=>{
        model=await request(action,{plan,student:selectedStudent});
        plan=structuredClone(model.plan);
        draw();
        status(action==='publish'?'课程已发布，学员可在「我的课程」打开。':'草稿已保存。');
      },'正在保存…');
    };
  }
  draw();
}

function showStudent(content,model,perform,status) {
  let assignment;
  const open=id=>perform(async()=>{assignment=await request('open',{id});draw(true);status('');},'正在打开课程…');
  function draw(focus=false) {
    if(!assignment){
      content.innerHTML=`<section class="panel below-body">${model.assignments.length?model.assignments.map(item=>
        `<p><button type="button" data-open="${esc(item.id)}">${esc(item.title)}</button>
        <span>第 ${item.version} 版 · ${item.done}/${item.total} 步</span></p>`).join(''):'<p>老师发布课程后会显示在这里。</p>'}</section>`;
      content.querySelectorAll('[data-open]').forEach(button=>button.onclick=()=>open(button.dataset.open));
      return;
    }
    const {plan,index,result}=assignment;
    const step=plan.steps[index];
    content.innerHTML=`<section class="panel below-body"><div class="actions"><a href="/?view=courses">返回我的课程</a>
      <span>${esc(plan.title)} · 第 ${assignment.version} 版${step?` · ${index+1} / ${plan.steps.length}`:''}</span></div>
      ${step?`<form><fieldset class="course-fieldset">${stepContent(step,model.catalog,assignment.code)}
        <div class="actions"><button type="submit" class="primary" value="${step.kind==='code'?'run':step.kind}">${{read:'下一步',predict:'检查预测',code:'验收代码'}[step.kind]}</button>
        ${step.kind==='code'?'<button type="submit" value="save-code">保存代码草稿</button>':''}</div>
      </fieldset></form>`:'<h2 tabindex="-1">本课已完成</h2>'}
      ${result&&(!step||step.kind==='code')?`<p><strong>${esc(outcomes[result.outcome])}</strong></p>
        ${result.output?`<details><summary>查看实际执行输出</summary><pre class="pi-log">${esc(result.output)}</pre></details>`:''}
        ${result.compilerOutput?`<details><summary>查看编译诊断</summary><pre class="pi-log">${esc(result.compilerOutput)}</pre></details>`:''}`:''}
      ${!step?'<a href="/?view=rust-pi">查看 Rust 路线与独立练习</a>':''}</section>`;
    if(focus)content.querySelector('h2')?.focus();
    const form=content.querySelector('form');
    if(!form)return;
    form.onsubmit=event=>{
      event.preventDefault();
      const action=event.submitter?.value;
      if(!action)return;
      const fields=Object.fromEntries(new FormData(form));
      perform(async()=>{
        assignment=await request(action,{id:assignment.id,revision:assignment.revision,...fields});
        if(assignment.correct===false){status('再看看第二次调用 reply 之前，哪些消息真的被追加到了 history。');return;}
        if(assignment.index!==index&&action!=='read'){
          const button=document.createElement('button');
          button.type='button';
          button.className='primary';
          button.textContent=assignment.index===plan.steps.length?'查看完成情况':'继续下一步';
          button.onclick=()=>{draw(true);status('');};
          form.after(button);
          form.hidden=true;
          status(action==='predict'?'预测正确。原代码只把 User 和 Call 发给了模型。':'代码验收通过。');
          button.focus();
          return;
        }
        draw(action!=='save-code' && action!=='run' || assignment.index!==index);
        status(action==='save-code'?'代码草稿已保存。':'');
      },action==='run'?'正在编译并验收代码…':'');
    };
  }
  draw();
}
