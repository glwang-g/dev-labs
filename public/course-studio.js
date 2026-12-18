import {apiFetch} from './account-api.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const kindNames={read:'阅读',predict:'预测',code:'代码验收'};
const outcomes={passed:'代码验收通过',failed:'代码验收未通过',unavailable:'远端验收暂不可用',interrupted:'验收中断'};
const example=source=>`<details><summary>查看修复前的示例</summary><pre class="pi-log">${esc(source)}</pre></details>`;
const option=(id,label)=>`<option value="${esc(id)}">${esc(label)}</option>`;
const questionExample=`<details class="course-question-example">
  <summary>查看填题样例</summary>
  <p><strong>题目名称</strong>　结果明明在历史里，为什么查不到？</p>
  <p><strong>知识点</strong>　用调用 ID 匹配工具调用和工具结果。</p>
  <p><strong>程序片段</strong></p>
  <pre class="pi-log"><code>fn main() {
    let history = [
        ("Call", "read-7", ""),
        ("Result", "read-8", "笔记内容"),
    ];
    let result = history.iter()
        .find(|message| message.0 == "Result" &amp;&amp; message.1 == "read-7")
        .map(|message| message.2);
    println!("{result:?}");
}</code></pre>
  <p><strong>题干</strong>　运行后会打印什么？</p>
  <ol>
    <li><code>Some("笔记内容")</code>。选错时的反馈：这条结果的 ID 是 <code>read-8</code>。代码正在找哪个 ID？</li>
    <li><code>None</code>（正确答案）</li>
    <li><code>Some("")</code>。选错时的反馈：空字符串在 <code>Call</code> 那条记录里。它符合消息类型的条件吗？</li>
  </ol>
  <p><strong>答对后的解析</strong>　两条消息都无法同时满足类型和 ID 条件，所以打印 <code>None</code>。把第二条的 ID 改成 <code>read-7</code>，才会找到笔记内容。</p>
</details>`;

async function request(action,fields={}) {
  const response=await apiFetch('/api/course-studio',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({action,...fields})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error);
  return result;
}

function stepContent(step,catalog,code,question) {
  const prompt=question?.prompt||catalog.question;
  const choices=question?.choices||catalog.choices;
  return `<h2 tabindex="-1">${esc(step.title)}</h2>${step.text?`<p class="course-note">${esc(step.text)}</p>`:''}${
    step.kind==='read'?(step.example?example(catalog.starter):''):
    step.kind==='predict'?`${question?`<pre class="pi-log">${esc(question.snippet)}</pre>`:example(catalog.starter)}
      <label>${esc(prompt)}<select class="text-field" name="answer" required>
      <option value="">请选择一个答案</option>${choices.map(choice=>option(choice.id,choice.label)).join('')}</select></label>`:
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
    const fields=content.querySelectorAll('fieldset');
    fields.forEach(field=>{field.disabled=true;});
    showStatus(message);
    try {await task();}
    catch(error){showStatus(error.message);}
    finally {fields.forEach(field=>{field.disabled=false;});}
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
  let preview=-1,editing=true,selectedVersion=model.versions[0]?.number;
  let editingQuestion=false, questionId='';
  function readForm() {
    const form=content.querySelector('[data-course-draft]');
    if(!form || !editing)return;
    const values=new FormData(form);
    plan={title:values.get('title'),questionId:values.get('questionId')||'',steps:plan.steps.map((step,index)=>({...step,
      title:values.get('title'+index),text:values.get('text'+index),example:values.has('example'+index)}))};
  }
  function drawQuestion() {
    const saved=model.questions.find(question=>question.id===questionId);
    const fields=saved?.fields||{};
    const slots=['1','2','3','4'];
    content.innerHTML=`<section class="panel below-body"><h2 tabindex="-1">程序预测题编辑器</h2>
      <form><fieldset class="course-fieldset">
        <div class="actions"><button type="button" data-back>返回课程编排</button></div>
        ${questionExample}
        <label>题库<select class="text-field" data-question-picker><option value="">新建题目</option>
          ${model.questions.map(question=>option(question.id,question.fields.title)).join('')}</select></label>
        <label>题目名称<input class="text-field" name="title" value="${esc(fields.title)}" maxlength="100" required></label>
        <label>知识点<input class="text-field" name="concept" value="${esc(fields.concept)}" maxlength="150" required></label>
        <label>程序片段<textarea class="text-field" name="snippet" rows="8" maxlength="6000" spellcheck="false"
          autocapitalize="off" autocomplete="off" required>${esc(fields.snippet)}</textarea></label>
        <label>题干<textarea class="text-field" name="prompt" rows="2" maxlength="2000" required>${esc(fields.prompt)}</textarea></label>
        <div class="course-question-options">${slots.map(id=>{
          const choice=fields.choices?.find(item=>item.id===id);
          return `<div class="course-choice">
            <label>选项 ${id}<input class="text-field" name="choice${id}" value="${esc(choice?.label)}" maxlength="500" ${Number(id)<=2?'required':''}></label>
            <label class="course-checkbox"><input type="radio" name="answer" value="${id}" ${fields.answer===id?'checked':''} required>设为正确答案</label>
            <label>选错时的反馈（可选）<textarea class="text-field" name="feedback${id}" rows="2" maxlength="1200">${esc(choice?.feedback)}</textarea></label>
          </div>`;
        }).join('')}</div>
        <label>答对后的解析<textarea class="text-field" name="explanation" rows="3" maxlength="2000" required>${esc(fields.explanation)}</textarea></label>
        <div class="actions"><button type="submit" value="save">保存到题库</button>
          <button type="submit" class="primary" value="use">保存并用于本课</button></div>
      </fieldset></form></section>`;
    const form=content.querySelector('form');
    const picker=form.querySelector('[data-question-picker]');
    picker.value=questionId;
    picker.onchange=()=>{questionId=picker.value;status('');drawQuestion();};
    form.querySelector('[data-back]').onclick=()=>{editingQuestion=false;status('');draw();};
    form.onsubmit=event=>{
      event.preventDefault();
      const values=new FormData(form);
      const use=event.submitter?.value==='use';
      const question=Object.fromEntries(['title','concept','snippet','prompt','answer','explanation']
        .map(name=>[name,values.get(name)]));
      question.choices=slots.map(id=>({label:values.get('choice'+id),feedback:values.get('feedback'+id)}));
      perform(async()=>{
        model=await request('save-question',{id:questionId,question});
        questionId=model.savedQuestion;
        if(use){plan.questionId=questionId;editingQuestion=false;draw();}
        else drawQuestion();
        status(use?'题目已加入课程草稿。':'题目已保存到题库。');
      },'正在保存题目…');
    };
  }
  function drawAssignments() {
    const form=content.querySelector('[data-course-assign]');
    if(!form)return;
    const {learners,progress,versions}=model;
    const version=form.elements.version;
    version.value=selectedVersion ?? versions[0].number;
    const assigned=new Set(progress.filter(item=>item.version===Number(version.value)).map(item=>item.student));
    const choices=form.querySelector('[data-course-learners]');
    choices.innerHTML=learners.length?learners.map(student=>{
      const alreadyAssigned=assigned.has(student.id);
      return `<label class="course-checkbox"><input type="checkbox" name="student" value="${esc(student.id)}"
        ${alreadyAssigned?'checked disabled':''}>${esc(student.name)}${alreadyAssigned?'（已分配）':''}</label>`;
    }).join(''):'<p class="muted">绑定学员后可在这里分配课程。</p>';
    const submit=form.querySelector('button');
    const updateSubmit=()=>{submit.disabled=!form.querySelector('input[name="student"]:checked:not(:disabled)');};
    choices.onchange=updateSubmit;
    updateSubmit();
    version.onchange=()=>{selectedVersion=Number(version.value);drawAssignments();};
    form.onsubmit=event=>{
      event.preventDefault();
      if(submit.disabled)return;
      const fields=new FormData(form);
      readForm();
      perform(async()=>{
        model=await request('assign',{version:Number(fields.get('version')),students:fields.getAll('student')});
        draw();
        status('课程已分配，学员可在「我的课程」打开。');
      },'正在分配课程…');
    };
  }
  function draw() {
    const {catalog,learners,progress,versions}=model;
    if(editingQuestion){drawQuestion();return;}
    const question=model.questions.find(item=>item.id===plan.questionId)?.fields;
    const predictionAnswer=question
      ? question.choices.find(choice=>choice.id===question.answer)
      : catalog.choices.find(choice=>choice.id===model.predictionAnswer);
    if(!editing){
      content.innerHTML=`<section class="panel below-body"><div class="actions">
        <button type="button" data-edit>返回编排</button><span>学生预览 · ${preview+1} / ${plan.steps.length}</span></div>
        ${stepContent(plan.steps[preview],catalog,undefined,question)}
        <div class="actions"><button type="button" data-prev ${preview===0?'disabled':''}>上一步</button>
        <button type="button" data-next ${preview+1===plan.steps.length?'disabled':''}>下一步</button></div></section>`;
      content.querySelector('[data-edit]').onclick=()=>{editing=true;draw();};
      content.querySelector('[data-prev]').onclick=()=>{preview--;draw();};
      content.querySelector('[data-next]').onclick=()=>{preview++;draw();};
      return;
    }
    content.innerHTML=`<section class="panel below-body"><form data-course-draft><fieldset class="course-fieldset">
      <div class="actions"><button type="button" data-edit-question>打开题目编辑器</button></div>
      <label>课程名称<input class="text-field" name="title" value="${esc(plan.title)}" maxlength="100" required></label>
      <ol class="course-steps">${plan.steps.map((step,index)=>`<li>
        <h2>${kindNames[step.kind]}</h2>
        <label>步骤名称<input class="text-field" name="title${index}" value="${esc(step.title)}" maxlength="100" required></label>
        <label>给学生的说明<textarea class="text-field" name="text${index}" maxlength="2000" rows="2">${esc(step.text)}</textarea></label>
        ${step.kind==='read'?`<label class="course-checkbox"><input type="checkbox" name="example${index}" ${step.example?'checked':''}>附上本课原始 Rust 示例</label>
        <p class="muted">学生阅读后点「下一步」。发布前请填写说明或附上示例。</p>`:
        step.kind==='predict'?`<label>预测题<select class="text-field" name="questionId">
          <option value="">Rust 首课模板题</option>${model.questions.map(item=>option(item.id,item.fields.title)).join('')}</select></label>
          <details><summary>查看题目和答案</summary><p>${esc(question?.prompt||catalog.question)}</p>
          <p>标准答案为 <strong>${esc(predictionAnswer?.label)}</strong>。</p></details>`:
        `<details><summary>查看固定代码验收标准</summary>
          <p>${esc(catalog.codeBrief)}</p><p>文件存在时检查实际读到的内容，文件缺失时检查错误结果。两种情况下都要保留原调用 ID，并按顺序发送消息。</p></details>`}
        <div class="actions"><button type="button" data-shift="-1" data-index="${index}" ${index===0?'disabled':''}>上移</button>
        <button type="button" data-shift="1" data-index="${index}" ${index===plan.steps.length-1?'disabled':''}>下移</button>
        ${step.kind==='read'?`<button type="button" data-remove="${index}">移除阅读步骤</button>`:''}</div></li>`).join('')}</ol>
      <div class="actions"><button type="button" data-add ${plan.steps.length>=8?'disabled':''}>添加阅读步骤</button>
        <button type="button" data-preview>学生预览</button><button type="submit" value="save">保存草稿</button>
        <button class="primary" type="submit" value="publish">发布课程</button></div>
    </fieldset></form></section>
    <section class="panel below-body"><h2>已发布课程</h2>
      ${versions.length?`<form data-course-assign><fieldset class="course-fieldset">
        <label>课程版本<select class="text-field" name="version">${versions.map(item=>option(item.number,item.title+' · 第 '+item.number+' 版')).join('')}</select></label>
        <div data-course-learners></div><div class="actions"><button class="primary" type="submit" disabled>分配给所选学员</button></div>
      </fieldset></form>`:'<p>发布后，可在这里选择课程版本并分配给学员。</p>'}</section>
    <section class="panel below-body"><h2>学员进度</h2>${progress.length?progress.map(item=>`<p>
      <strong>${esc(learners.find(student=>student.id===item.student)?.name)}</strong> · ${esc(item.title)} · 第 ${item.version} 版 ·
      ${item.done}/${item.total} 步 ${item.next?'· '+esc(item.next):'· 已完成'}</p>`).join(''):'<p>课程分配后可在这里查看进度。</p>'}</section>`;
    const form=content.querySelector('[data-course-draft]');
    form.elements.questionId.value=plan.questionId||'';
    form.elements.questionId.onchange=()=>{readForm();draw();content.querySelector('[name="questionId"]').focus();};
    form.onclick=event=>{
      const button=event.target.closest('button');
      if(!button || button.type==='submit')return;
      readForm();
      if(button.hasAttribute('data-edit-question')){
        editingQuestion=true;
        questionId=plan.questionId||'';
      }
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
        model=await request(action,{plan});
        plan=structuredClone(model.plan);
        if(action==='publish')selectedVersion=model.versions[0].number;
        draw();
        status(action==='publish'?'课程已发布。可在「已发布课程」分配给学员。':'草稿已保存。');
      },'正在保存…');
    };
    drawAssignments();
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
        <span>第 ${item.version} 版 · ${item.done}/${item.total} 步</span></p>`).join(''):'<p>老师分配给你的课程会显示在这里。</p>'}</section>`;
      content.querySelectorAll('[data-open]').forEach(button=>button.onclick=()=>open(button.dataset.open));
      return;
    }
    const {plan,index,result}=assignment;
    const step=plan.steps[index];
    content.innerHTML=`<section class="panel below-body"><div class="actions"><a href="/?view=courses">返回我的课程</a>
      <span>${esc(plan.title)} · 第 ${assignment.version} 版${step?` · ${index+1} / ${plan.steps.length}`:''}</span></div>
      ${step?`<form><fieldset class="course-fieldset">${stepContent(step,model.catalog,assignment.code,assignment.question)}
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
        if(assignment.correct===false){status(assignment.feedback);return;}
        if(assignment.index!==index&&action!=='read'){
          const button=document.createElement('button');
          button.type='button';
          button.className='primary';
          button.textContent=assignment.index===plan.steps.length?'查看完成情况':'继续下一步';
          button.onclick=()=>{draw(true);status('');};
          form.after(button);
          form.hidden=true;
          status(action==='predict'?'预测正确。'+assignment.feedback:'代码验收通过。');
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
