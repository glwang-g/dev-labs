import {apiFetch} from './account-api.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const kindNames={read:'阅读',predict:'预测',code:'代码验收',manual:'动手验收'};
const outcomes={passed:'代码验收通过',failed:'代码验收未通过',unavailable:'远端验收暂不可用',interrupted:'验收中断'};
const example=source=>`<details><summary>查看修复前的示例</summary><pre class="pi-log">${esc(source)}</pre></details>`;
const option=(id,label)=>`<option value="${esc(id)}">${esc(label)}</option>`;
const prepRoles=[['practice','练习'],['transfer','独立变式'],['remediation','补练']];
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

function codeResultMarkup(result) {
  if(!result)return '';
  return `<p><strong>${esc(outcomes[result.outcome])}</strong></p>
    ${result.output?`<details><summary>查看实际执行输出</summary><pre class="pi-log">${esc(result.output)}</pre></details>`:''}
    ${result.compilerOutput?`<details><summary>查看编译诊断</summary><pre class="pi-log">${esc(result.compilerOutput)}</pre></details>`:''}`;
}

function stepContent(step,catalog,code,question,codeBrief=catalog.codeBrief,submission) {
  const prompt=question?.prompt||catalog.question;
  const choices=question?.choices||catalog.choices;
  return `<h2 tabindex="-1">${esc(step.title)}</h2>${step.text?`<p class="course-note">${esc(step.text)}</p>`:''}${
    step.kind==='read'?(step.example?example(catalog.starter):''):
    step.kind==='predict'?`${question?`<pre class="pi-log">${esc(question.snippet)}</pre>`:example(catalog.starter)}
      <label>${esc(prompt)}<select class="text-field" name="answer" required>
      <option value="">请选择一个答案</option>${choices.map(choice=>option(choice.id,choice.label)).join('')}</select></label>`:
    step.kind==='manual'?`<p class="course-note">验收规则：${esc(step.criteria)}</p>
      ${submission?.feedback?`<p class="course-note">教师意见：${esc(submission.feedback)}</p>`:''}
      <label>作品或结果<textarea class="text-field" name="response" rows="8" maxlength="12000" required
        ${submission?.status==='pending'?'readonly':''}>${esc(submission?.response)}</textarea></label>`:
    `<p>${esc(codeBrief)}</p><label>src/lib.rs<textarea class="text-field" name="code" rows="16" spellcheck="false"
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

function prepTabs(group,label,tabs,active) {
  return `<div class="course-prep-tabs" id="${group}-tabs" role="tablist" aria-label="${label}">${tabs.map(([id,name,comparison])=>
    `<button type="button" role="tab" id="${group}-tab-${id}" data-tab="${id}" aria-controls="${group}-panel-${id}"
      aria-selected="${id===active}" tabindex="${id===active?'0':'-1'}">${esc(name)}
      ${comparison?`<small class="course-prep-comparison">${esc(comparison)}</small>`:''}</button>`).join('')}</div>`;
}

function bindPrepTabs(tabList,select) {
  const tabs=[...tabList.querySelectorAll('[role="tab"]')];
  for(const [index,tab] of tabs.entries()){
    tab.onclick=()=>select(tab.dataset.tab);
    tab.onkeydown=event=>{
      const positions={ArrowLeft:(index-1+tabs.length)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1};
      const next=tabs[positions[event.key]];
      if(!next)return;
      event.preventDefault();
      select(next.dataset.tab);
    };
  }
}

function showPrep(content,state,checks,perform,status,back,adopt) {
  const {input,model,tab}=state;
  const tabs=[['input','备课要求'],['batch','候选方案']];
  const viewingFavorites=tab==='favorites';
  const related=viewingFavorites?model.favorites:model.batch;
  const candidateIndex=Math.max(0,related.findIndex(item=>item.id===state.candidateIds[tab]));
  const candidate=related[candidateIndex];
  const firstInGroup=5*Math.floor(candidateIndex/5);
  const visibleCandidates=related.slice(firstInGroup,firstInGroup+5);
  const activeRole=candidate&&(state.activeRoles[candidate.id]||'practice');
  const favorite=candidate&&model.favorites.some(item=>item.id===candidate.id);
  const selected=candidate&&(state.selections[candidate.id]||['practice','transfer']);
  const planContent=candidate?`<fieldset class="course-fieldset">
    <div class="course-prep-nav"><h3>${esc(candidate.title)}</h3>
      <button type="button" data-prep-favorite aria-pressed="${favorite}">${favorite?'取消收藏':'收藏'}</button></div>
    <p>${esc(candidate.scenario)}</p><p><strong>学习目标</strong>　${esc(candidate.goal)}</p>
    <p><strong>常见误解</strong>　${esc(candidate.misconception)}</p>
    ${candidate.needsReview?`<p class="callout amber">验收待核对　${esc(candidate.needsReview)}</p>`:''}
    ${prepTabs('prep-role','方案环节',prepRoles,activeRole)}
    ${prepRoles.map(([role])=>{
      const task=candidate[role];
      const check=checks.find(item=>item.id===task.checkId);
      return `<div class="course-choice" id="prep-role-panel-${role}" role="tabpanel" aria-labelledby="prep-role-tab-${role}" ${role===activeRole?'':'hidden'}>
        <strong>${esc(task.title)}</strong><p class="course-note">${esc(task.instructions)}</p>
        <p class="muted">建议验收　${esc(task.acceptance)}</p>
        ${check?`<details><summary>核对规则 · ${esc(check.title)}</summary><p>${esc(check.brief)}</p></details>`: ''}</div>`;
    }).join('')}
    <div role="group" aria-label="要加入草稿的环节">${prepRoles.map(([role,label])=>{
      const kind=state.stepKinds[candidate.id]?.[role]||'';
      return `<div class="course-prep-selection">
        <label class="course-checkbox"><input type="checkbox" name="role" value="${role}" ${selected.includes(role)?'checked':''}>${label}</label>
        <label>${label}的步骤类型<select class="text-field" name="kind-${role}" ${selected.includes(role)?'required':'disabled'}>
          <option value="">请选择步骤类型</option>
          <option value="read" ${kind==='read'?'selected':''}>阅读</option>
          <option value="manual" ${kind==='manual'?'selected':''}>动手验收</option>
        </select></label></div>`;
    }).join('')}</div>
    <div class="actions"><button type="submit" class="primary">加入课程草稿</button></div>
    </fieldset>`:'';
  const candidateContent=candidate?`${viewingFavorites?'':'<div class="actions"><button type="button" data-prep-next>生成下一屏</button></div>'}
    ${viewingFavorites&&related.length>5?`<div class="actions">
      <button type="button" data-prep-group="-1" ${firstInGroup===0?'disabled':''}>上一组</button>
      <button type="button" data-prep-group="1" ${firstInGroup+5>=related.length?'disabled':''}>下一组</button></div>`:''}
    ${prepTabs('prep-candidate','选择方案',visibleCandidates.map(item=>[item.id,item.title,
      item.comparison||(item.scenario.length>80?item.scenario.slice(0,79)+'…':item.scenario)]),candidate.id)}
    ${visibleCandidates.map(item=>`<section id="prep-candidate-panel-${item.id}" role="tabpanel"
      aria-labelledby="prep-candidate-tab-${item.id}" ${item.id===candidate.id?'':'hidden'}>
      ${item.id===candidate.id?`<form data-prep-candidate>${planContent}</form>`:''}</section>`).join('')}`:
    (viewingFavorites?'<p>还没有收藏的方案。</p>':
      state.generationFailed?'<p>本次没有生成候选。</p><button type="button" data-prep-next>重试生成</button>':
      '<p>先在「备课要求」生成方案。</p>');
  content.innerHTML=`<section class="panel below-body course-prep"><h2 tabindex="-1">${viewingFavorites?'我的收藏':'AI 备课'}</h2>
    <div class="actions course-prep-nav">
      <button type="button" data-prep-back>${viewingFavorites?'返回 AI 备课':'返回课程编排'}</button>
      ${viewingFavorites?'':`<button type="button" data-prep-favorites>我的收藏（${model.favorites.length}）</button>`}</div>
    ${viewingFavorites?'':prepTabs('prep','备课导航',tabs,tab)}
    <section id="prep-panel-input" ${viewingFavorites?'':'role="tabpanel" aria-labelledby="prep-tab-input"'} ${tab==='input'?'':'hidden'}>
      <form data-prep-form><fieldset class="course-fieldset">
        <label>知识点<input class="text-field" name="concept" maxlength="150" value="${esc(input.concept)}" required></label>
        <label>教学要求<textarea class="text-field" name="brief" rows="3" maxlength="2000"
          placeholder="例如：学生会写循环，刚接触读文件。练习控制在 15 分钟。">${esc(input.brief)}</textarea></label>
        <label>每批方案数<select class="text-field" name="count">${[1,2,3,4,5].map(count=>option(count,count)).join('')}</select></label>
        <div class="actions"><button type="submit" class="primary">生成一批方案</button></div>
        <p class="muted">生成时会将本次填写的知识点、教学要求和方案数发送给已配置的 AI 服务。</p>
      </fieldset></form>
    </section>
    ${viewingFavorites?candidateContent:`<section id="prep-panel-batch" role="tabpanel" aria-labelledby="prep-tab-batch" ${tab==='batch'?'':'hidden'}>
      ${state.loading?'<p>正在生成备课候选，请稍候…</p>':tab==='batch'?candidateContent:''}</section>`}
  </section>`;
  const form=content.querySelector('[data-prep-form]');
  form.elements.count.value=input.count||3;
  const capture=()=>{state.input=Object.fromEntries(new FormData(form));};
  const redraw=selector=>{
    showPrep(content,state,checks,perform,status,back,adopt);
    if(selector)content.querySelector(selector)?.focus();
  };
  function run(task,message) {
    state.busy=true;
    return perform(task,message).finally(()=>{state.busy=false;});
  }
  const navigation=content.querySelector('#prep-tabs');
  if(navigation)bindPrepTabs(navigation,id=>{
    if(state.busy||id===tab)return;
    capture();
    state.tab=id;
    redraw('#prep-tab-'+id);
  });
  content.querySelector('[data-prep-back]').onclick=()=>{
    if(state.busy)return;
    capture();
    if(viewingFavorites){state.tab=state.returnTab;redraw('#prep-tab-'+state.tab);}
    else back();
  };
  const favorites=content.querySelector('[data-prep-favorites]');
  if(favorites)favorites.onclick=()=>{
    if(state.busy)return;
    capture();
    state.returnTab=tab;
    state.tab='favorites';
    redraw('.course-prep h2');
  };
  function generate() {
    capture();
    const {concept,brief,count}=state.input;
    if(!concept.trim()){
      state.tab='input';
      redraw('[name="concept"]');
      status('请先填写知识点。');
      return;
    }
    state.tab='batch';
    state.loading=true;
    state.generationFailed=false;
    redraw('#prep-tab-batch');
    run(async()=>{
      try {
        state.model=await request('prep-generate',{concept,brief,count:Number(count)});
        state.candidateIds.batch=state.model.batch[0]?.id;
      } catch(error) {
        state.generationFailed=true;
        throw error;
      } finally {
        state.loading=false;
        redraw('#prep-tab-batch');
      }
      status(`已生成 ${state.model.batch.length} 套候选。`);
    },'正在生成备课候选…');
  }
  form.onsubmit=event=>{event.preventDefault();generate();};
  const next=content.querySelector('[data-prep-next]');
  if(next)next.onclick=generate;
  const card=content.querySelector('[data-prep-candidate]');
  if(!card)return;
  function chooseCandidate(id) {
    if(state.busy||id===candidate.id)return;
    state.candidateIds[tab]=id;
    redraw('#prep-candidate-tab-'+id);
  }
  bindPrepTabs(content.querySelector('#prep-candidate-tabs'),chooseCandidate);
  content.querySelectorAll('[data-prep-group]').forEach(button=>{
    button.onclick=()=>chooseCandidate(related[firstInGroup+5*Number(button.dataset.prepGroup)].id);
  });
  bindPrepTabs(card.querySelector('#prep-role-tabs'),role=>{
    if(role===activeRole)return;
    state.activeRoles[candidate.id]=role;
    redraw('#prep-role-tab-'+role);
  });
  card.onchange=()=>{
    const roles=new FormData(card).getAll('role');
    state.selections[candidate.id]=roles;
    state.stepKinds[candidate.id]=Object.fromEntries(prepRoles.map(([role])=>{
      const select=card.elements.namedItem('kind-'+role);
      select.disabled=!roles.includes(role);
      select.required=!select.disabled;
      return [role,select.value];
    }));
  };
  card.querySelector('[data-prep-favorite]').onclick=()=>{
    run(async()=>{
      state.model=await request('prep-favorite',{id:candidate.id,favorite:!favorite});
      redraw(viewingFavorites?'.course-prep h2':'[data-prep-favorite]');
      status(favorite?'已取消收藏。':'已收藏方案。');
    },'');
  };
  card.onsubmit=event=>{
    event.preventDefault();
    if(state.busy)return;
    const values=new FormData(card);
    const roles=values.getAll('role');
    if(!roles.length){status('请至少选择一个环节。');return;}
    const steps=roles.map(role=>({role,kind:values.get('kind-'+role)}));
    if(steps.some(({kind})=>!['read','manual'].includes(kind))){status('请为每个勾选的环节选择步骤类型。');return;}
    adopt(candidate,steps);
  };
}

function showTeacher(content,initial,perform,status) {
  let model=initial,plan=structuredClone(model.plan);
  let preview=-1,editing=true,selectedVersion=model.versions[0]?.number;
  let editingQuestion=false, questionId='';
  let editingPrep=false;
  const prep={input:{concept:plan.steps.find(step=>step.concept)?.concept||''},model:null,tab:'input',
    candidateIds:{},activeRoles:{},selections:{},stepKinds:{},busy:false};
  function readForm() {
    const form=content.querySelector('[data-course-draft]');
    if(!form || !editing)return;
    const values=new FormData(form);
    plan={title:values.get('title'),questionId:values.get('questionId')||'',steps:plan.steps.map((step,index)=>({...step,
      title:values.get('title'+index),text:values.get('text'+index),example:values.has('example'+index),
      ...(step.kind==='manual'&&{criteria:values.get('criteria'+index)}),
      ...(step.kind==='code'&&{checkId:values.get('check'+index),concept:values.get('concept'+index),starter:values.get('starter'+index)})}))};
  }
  const checkFor = step=>model.codeChecks.find(check=>check.id===(step.checkId||'loop'));
  function codeFields(step,index) {
    const check=checkFor(step);
    return `<label>知识点<input class="text-field" name="concept${index}" maxlength="150" value="${esc(step.concept)}"></label>
      <label>验收规则<select class="text-field" name="check${index}">
      ${model.codeChecks.map(item=>option(item.id==='loop'?'':item.id,item.title)).join('')}</select></label>
      <p data-check-brief>${esc(check.brief)}</p>
      ${step.origin?`<details><summary>查看 AI 备课建议</summary>
        <p>建议验收　${esc(step.origin.acceptance)}</p>
        ${step.origin.needsReview?`<p class="callout amber">验收待核对　${esc(step.origin.needsReview)}</p>`:''}</details>`:''}
      <details><summary>设置起始代码</summary>
        <label>起始代码（留空使用所选规则的模板）<textarea class="text-field" name="starter${index}" rows="8"
          maxlength="16000" spellcheck="false" autocapitalize="off" autocomplete="off">${esc(step.starter)}</textarea></label>
        <details><summary>查看规则自带的模板</summary><pre class="pi-log" data-check-template>${esc(check.starter)}</pre></details>
      </details>
      <details><summary>试跑参考解或常见错误解</summary>
        <label>待试跑代码<textarea class="text-field" data-trial-code rows="8" maxlength="40000"
          spellcheck="false" autocapitalize="off" autocomplete="off"></textarea></label>
        <p class="muted">点击后会把试跑框里的代码发送到 Rust 执行器。试跑结果只显示在这里。</p>
        <button type="button" data-try-code="${index}">远端试跑</button>
        <div data-trial-result role="status"></div>
      </details>`;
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
    if(editingPrep){
      showPrep(content,prep,model.codeChecks,perform,status,()=>{editingPrep=false;status('');draw();},(candidate,steps)=>{
        if(plan.steps.length+steps.length>8){status('课程最多八步。请减少选中的环节，或先调整课程草稿。');return;}
        plan.steps.push(...steps.map(({role,kind})=>{
          const task=candidate[role];
          return {kind,title:task.title,text:task.instructions,...(kind==='manual'&&{criteria:task.acceptance})};
        }));
        editingPrep=false;
        draw();
        status('已加入课程草稿。动手步骤的验收规则可直接编辑。');
      });
      return;
    }
    if(editingQuestion){drawQuestion();return;}
    const question=model.questions.find(item=>item.id===plan.questionId)?.fields;
    const predictionAnswer=question
      ? question.choices.find(choice=>choice.id===question.answer)
      : catalog.choices.find(choice=>choice.id===model.predictionAnswer);
    if(!editing){
      const step=plan.steps[preview];
      const check=step.kind==='code'?checkFor(step):null;
      content.innerHTML=`<section class="panel below-body"><div class="actions">
        <button type="button" data-edit>返回编排</button><span>学生预览 · ${preview+1} / ${plan.steps.length}</span></div>
        ${stepContent(step,catalog,step.starter||check?.starter,question,check?.brief)}
        <div class="actions"><button type="button" data-prev ${preview===0?'disabled':''}>上一步</button>
        <button type="button" data-next ${preview+1===plan.steps.length?'disabled':''}>下一步</button></div></section>`;
      content.querySelector('[data-edit]').onclick=()=>{editing=true;draw();};
      content.querySelector('[data-prev]').onclick=()=>{preview--;draw();};
      content.querySelector('[data-next]').onclick=()=>{preview++;draw();};
      return;
    }
    content.innerHTML=`<section class="panel below-body"><form data-course-draft><fieldset class="course-fieldset">
      <div class="actions"><button type="button" data-edit-question>打开题目编辑器</button>
        <button type="button" data-prep>AI 备课</button></div>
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
        step.kind==='manual'?`<label>验收规则<textarea class="text-field" name="criteria${index}" maxlength="2000" rows="3">${esc(step.criteria)}</textarea></label>
        <p class="muted">学员提交作品后，由教师按这条规则核对。</p>`:codeFields(step,index)}
        <div class="actions"><button type="button" data-shift="-1" data-index="${index}" ${index===0?'disabled':''}>上移</button>
        <button type="button" data-shift="1" data-index="${index}" ${index===plan.steps.length-1?'disabled':''}>下移</button>
        <button type="button" data-remove="${index}">移除步骤</button></div></li>`).join('')}</ol>
      <div class="actions"><button type="button" data-add="read" ${plan.steps.length>=8?'disabled':''}>添加阅读步骤</button>
        <button type="button" data-add="predict" ${plan.steps.length>=8||plan.steps.some(step=>step.kind==='predict')?'disabled':''}>添加预测题</button>
        <button type="button" data-add="code" ${plan.steps.length>=8?'disabled':''}>添加动手题</button>
        <button type="button" data-preview ${plan.steps.length?'':'disabled'}>学生预览</button><button type="submit" value="save">保存草稿</button>
        <button class="primary" type="submit" value="publish">发布课程</button></div>
    </fieldset></form></section>
    <section class="panel below-body"><h2>已发布课程</h2>
      ${versions.length?`<form data-course-assign><fieldset class="course-fieldset">
        <label>课程版本<select class="text-field" name="version">${versions.map(item=>option(item.number,item.title+' · 第 '+item.number+' 版')).join('')}</select></label>
        <div data-course-learners></div><div class="actions"><button class="primary" type="submit" disabled>分配给所选学员</button></div>
      </fieldset></form>`:'<p>发布后，可在这里选择课程版本并分配给学员。</p>'}</section>
    ${model.reviews?.length?`<section class="panel below-body"><h2>待验收的作品</h2>${model.reviews.map((item,index)=>`
      <form class="course-fieldset" data-review="${index}">
        <h3>${esc(item.title)} · ${esc(learners.find(student=>student.id===item.student)?.name)}</h3>
        <p class="course-note">验收规则：${esc(item.criteria)}</p><pre class="pi-log">${esc(item.response)}</pre>
        <label>反馈<textarea class="text-field" name="feedback" maxlength="1000" rows="2"></textarea></label>
        <div class="actions"><button type="submit" value="passed">通过</button>
        <button type="submit" value="revise">退回修改</button></div>
      </form>`).join('')}</section>`:''}
    <section class="panel below-body"><h2>学员进度</h2>${progress.length?progress.map(item=>`<p>
      <strong>${esc(learners.find(student=>student.id===item.student)?.name)}</strong> · ${esc(item.title)} · 第 ${item.version} 版 ·
      ${item.done}/${item.total} 步 ${item.next?'· '+esc(item.next):'· 已完成'}</p>`).join(''):'<p>课程分配后可在这里查看进度。</p>'}</section>`;
    const form=content.querySelector('[data-course-draft]');
    content.querySelectorAll('[data-review]').forEach(review=>{
      review.onsubmit=event=>{
        event.preventDefault();
        const {id,revision}=model.reviews[Number(review.dataset.review)];
        const decision=event.submitter?.value;
        const feedback=review.elements.feedback.value;
        readForm();
        perform(async()=>{
          model=await request('review-manual',{id,revision,decision,feedback});
          draw();
          status(decision==='passed'?'已验收通过。':'已退回修改。');
        },'正在保存验收结果…');
      };
    });
    const questionPicker=form.elements.questionId;
    if(questionPicker){
      questionPicker.value=plan.questionId||'';
      questionPicker.onchange=()=>{readForm();draw();content.querySelector('[name="questionId"]').focus();};
    }
    plan.steps.forEach((step,index)=>{
      if(step.kind!=='code')return;
      const select=form.elements['check'+index];
      const row=select.closest('li');
      select.value=step.checkId==='loop'?'':step.checkId||'';
      select.onchange=()=>{
        const check=checkFor({checkId:select.value});
        row.querySelector('[data-check-brief]').textContent=check.brief;
        row.querySelector('[data-check-template]').textContent=check.starter;
        row.querySelector('[data-trial-result]').textContent='';
      };
    });
    form.onclick=event=>{
      const button=event.target.closest('button');
      if(!button || button.type==='submit')return;
      if(button.hasAttribute('data-try-code')){
        const row=button.closest('li');
        const output=row.querySelector('[data-trial-result]');
        const code=row.querySelector('[data-trial-code]').value;
        if(!code.trim()){output.textContent='请填入要试跑的代码。';return;}
        const checkId=form.elements['check'+button.dataset.tryCode].value;
        output.textContent='正在试跑…';
        perform(async()=>{
          try {output.innerHTML=codeResultMarkup(await request('try-code',{checkId,code}));}
          catch(error){output.textContent=error.message;}
        },'');
        return;
      }
      readForm();
      if(button.hasAttribute('data-prep')){
        perform(async()=>{
          const model=await request('prep');
          if(!prep.model&&model.request)prep.input=model.request;
          prep.model=model;
          editingPrep=true;
          draw();
          status('');
        },'正在打开 AI 备课…');
        return;
      }
      if(button.hasAttribute('data-edit-question')){
        editingQuestion=true;
        questionId=plan.questionId||'';
      }
      if(button.hasAttribute('data-preview')){editing=false;preview=0;}
      if(button.dataset.add)plan.steps.push({kind:button.dataset.add,title:kindNames[button.dataset.add],text:''});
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
      ${step?`<form><fieldset class="course-fieldset">${stepContent(step,model.catalog,assignment.code,assignment.question,assignment.codeBrief,assignment.submission)}
        <div class="actions"><button type="submit" class="primary" ${assignment.submission?.status==='pending'?'disabled':''} value="${step.kind==='code'?'run':step.kind}">${{read:'下一步',predict:'检查预测',code:'验收代码',manual:assignment.submission?.status==='pending'?'等待教师核对':'提交教师验收'}[step.kind]}</button>
        ${step.kind==='code'?'<button type="submit" value="save-code">保存代码草稿</button>':''}</div>
      </fieldset></form>`:'<h2 tabindex="-1">本课已完成</h2>'}
      ${(!step||step.kind==='code')?codeResultMarkup(result):''}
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
        status(action==='save-code'?'代码草稿已保存。':action==='manual'?'已提交，等待教师核对。':'');
      },action==='run'?'正在编译并验收代码…':'');
    };
  }
  draw();
}
