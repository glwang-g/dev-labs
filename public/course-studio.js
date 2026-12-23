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

function aiField(index,target,label,control) {
  return `<div class="course-ai-field"><div class="course-ai-field-heading"><label for="field-${target}-${index}">${label}</label>
    <button type="button" class="course-card-ai-trigger" popovertarget="card-ai-${index}" data-ai-field="${target}"
      data-ai-label="${label}" aria-label="AI 起草${label}">✦ AI</button></div>${control}</div>`;
}

function stepContent(step,catalog,code,question,codeBrief=catalog.codeBrief,submission) {
  const prompt=question?.prompt||catalog.question;
  const choices=question?.choices||catalog.choices;
  return `<div class="course-step-heading"><h2 tabindex="-1">${esc(step.title)}</h2>
    ${step.knowledge?`<button type="button" class="course-knowledge-trigger" popovertarget="course-knowledge" aria-label="查看知识点讲解">？</button>
      <aside id="course-knowledge" class="course-knowledge" popover aria-labelledby="course-knowledge-title">
        <h3 id="course-knowledge-title">知识点讲解</h3>
        <p class="course-note">${esc(step.knowledge)}</p>
        <button type="button" popovertarget="course-knowledge" popovertargetaction="hide">关闭</button>
      </aside>`:''}</div>${step.codeExample?`<details ${step.activity==='debug'?'open':''}><summary>${step.activity==='debug'?'待修复代码':'查看代码示例'}</summary>
      <pre class="pi-log">${esc(step.codeExample)}</pre></details>`:''}${step.kind==='manual'?`<section>
        <h3>题目</h3>${step.text?`<p class="course-note">${esc(step.text)}</p>`:'<p>这个版本还没有题面，请向教师确认任务。</p>'}
      </section>`:step.text?`<p class="course-note">${esc(step.text)}</p>`:''}${
    step.kind==='read'?(step.example?example(catalog.starter):''):
    step.kind==='predict'?`${question?`<pre class="pi-log">${esc(question.snippet)}</pre>`:example(catalog.starter)}
      <label>${esc(prompt)}<select class="text-field" name="answer" required>
      <option value="">请选择一个答案</option>${choices.map(choice=>option(choice.id,choice.label)).join('')}</select></label>`:
    step.kind==='manual'?`<section><h3>验收规则</h3><p class="course-note">${esc(step.criteria)}</p></section>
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
        ${task.example?`<p class="course-note">示例<br>${esc(task.example)}</p>`: ''}
        <p class="muted">建议验收　${esc(task.acceptance)}</p>
        ${check?`<details><summary>核对规则 · ${esc(check.title)}</summary><p>${esc(check.brief)}</p></details>`: ''}</div>`;
    }).join('')}
    <div class="course-prep-selection" role="group" aria-label="要加入草稿的动手题">${prepRoles.map(([role,label])=>
      `<label class="course-checkbox"><input type="checkbox" name="role" value="${role}" ${selected.includes(role)?'checked':''}>${label}</label>`).join('')}</div>
    <div class="actions"><button type="submit" class="primary">加入为动手验收</button></div>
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
  card.onchange=()=>{state.selections[candidate.id]=new FormData(card).getAll('role');};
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
    adopt(candidate,roles);
  };
}

function showTeacher(content,initial,perform,status) {
  let model=initial,plan=structuredClone(model.plan);
  let preview=-1,editing=true,selectedVersion,previewRemediation=false;
  let editingQuestion=false, questionId='';
  let editingPrep=false,lessonIntent='';
  const prep={input:{concept:plan.steps.find(step=>step.concept)?.concept||''},model:null,tab:'input',
    candidateIds:{},activeRoles:{},selections:{},busy:false};
  function readForm() {
    const form=content.querySelector('[data-course-draft]');
    if(!form || !editing)return;
    const values=new FormData(form);
    plan={title:values.get('title'),questionId:values.get('questionId')||'',steps:plan.steps.map((step,index)=>({...step,
      title:values.get('title'+index),text:values.get('text'+index),language:values.get('language'+index)||'',example:values.has('example'+index),
      ...(['manual','code'].includes(step.kind)&&{knowledge:values.get('knowledge'+index)||'',
        codeExample:values.get('codeExample'+index)||''}),
      ...(step.remediation&&{remediation:Object.fromEntries(['title','text','criteria','trigger'].map(field=>
        [field,values.get('branch-'+field+index)]))}),
      ...(step.kind==='manual'&&{criteria:values.get('criteria'+index),cases:values.get('cases'+index)||undefined,casesMode:values.get('casesMode'+index)??step.casesMode}),
      ...(step.kind==='code'&&{checkId:values.get('check'+index),concept:values.get('concept'+index),starter:values.get('starter'+index)})}))};
  }
  const checkFor = step=>model.codeChecks.find(check=>check.id===(step.checkId||'loop'));
  function codeFields(step,index) {
    const check=checkFor(step);
    return `${aiField(index,'concept','知识点',`<input id="field-concept-${index}" class="text-field" name="concept${index}" maxlength="150" value="${esc(step.concept)}">`)}
      <label>验收规则<select class="text-field" name="check${index}">
      ${model.codeChecks.map(item=>option(item.id==='loop'?'':item.id,item.title)).join('')}</select></label>
      <p data-check-brief>${esc(check.brief)}</p>
      ${step.origin?`<details><summary>查看 AI 备课建议</summary>
        <p>建议验收　${esc(step.origin.acceptance)}</p>
        ${step.origin.needsReview?`<p class="callout amber">验收待核对　${esc(step.origin.needsReview)}</p>`:''}</details>`:''}
      <details><summary>设置起始代码</summary>
        ${aiField(index,'starter','起始代码',`<textarea id="field-starter-${index}" class="text-field" name="starter${index}" rows="8"
          maxlength="16000" spellcheck="false" autocapitalize="off" autocomplete="off">${esc(step.starter)}</textarea>`)}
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
    const {learners,progress}=model;
    const assigned=new Set(progress.filter(item=>item.version===selectedVersion).map(item=>item.student));
    const choices=form.querySelector('[data-course-learners]');
    choices.innerHTML=learners.length?learners.map(student=>{
      const alreadyAssigned=assigned.has(student.id);
      return `<label class="course-checkbox"><input type="checkbox" name="student" value="${esc(student.id)}"
        ${alreadyAssigned?'checked disabled':''}>${esc(student.name)}${alreadyAssigned?'（已分配）':''}</label>`;
    }).join(''):'<p class="muted">绑定学员后可在这里分配课程。</p>';
    const submit=form.querySelector('button[type="submit"]');
    const updateSubmit=()=>{submit.disabled=!form.querySelector('input[name="student"]:checked:not(:disabled)');};
    choices.onchange=updateSubmit;
    updateSubmit();
    form.onsubmit=event=>{
      event.preventDefault();
      if(submit.disabled)return;
      const students=new FormData(form).getAll('student');
      const version=selectedVersion;
      readForm();
      perform(async()=>{
        model=await request('assign',{version,students});
        draw();
        status('课程已分配，学员可在「我的课程」打开。');
      },'正在分配课程…');
    };
  }
  function draw() {
    const {catalog,learners,progress,versions}=model;
    const published=versions.filter(item=>item.status==='published');
    const archived=versions.filter(item=>item.status==='archived');
    const deleted=versions.filter(item=>item.status==='deleted');
    if(editingPrep){
      showPrep(content,prep,model.codeChecks,perform,status,()=>{editingPrep=false;status('');draw();},(candidate,roles)=>{
        if(plan.steps.length+roles.length>8){status('课程最多八步。请减少选中的环节，或先调整课程草稿。');return;}
        plan.steps.push(...roles.map(role=>{
          const task=candidate[role];
          const text=task.example?task.instructions+'\n\n示例\n'+task.example:task.instructions;
          return {kind:'manual',role,title:task.title,text,criteria:task.acceptance};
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
      const mainTask=plan.steps[preview];
      const step=previewRemediation?{kind:'manual',...mainTask.remediation}:mainTask;
      const check=step.kind==='code'?checkFor(step):null;
      content.innerHTML=`<section class="panel below-body"><div class="actions">
        <button type="button" data-edit>返回编排</button><span>学生预览 · ${preview+1} / ${plan.steps.length}</span></div>
        ${stepContent(step,catalog,step.starter||check?.starter,question,check?.brief)}
        <div class="actions">${mainTask.remediation?`<button type="button" data-preview-branch>${previewRemediation?'返回原题':'预览未通过后的补练'}</button>`:''}
        <button type="button" data-prev ${preview===0?'disabled':''}>上一步</button>
        <button type="button" data-next ${preview+1===plan.steps.length?'disabled':''}>下一步</button></div></section>`;
      content.querySelector('[data-edit]').onclick=()=>{editing=true;draw();};
      content.querySelector('[data-prev]').onclick=()=>{preview--;previewRemediation=false;draw();};
      const branch=content.querySelector('[data-preview-branch]');
      if(branch)branch.onclick=()=>{previewRemediation=!previewRemediation;draw();};
      content.querySelector('[data-next]').onclick=()=>{preview++;previewRemediation=false;draw();};
      return;
    }
    content.innerHTML=`<section class="panel below-body"><form data-course-draft><fieldset class="course-fieldset">
      <section class="course-lesson-draft" aria-labelledby="course-lesson-draft-title"><h2 id="course-lesson-draft-title">从一段话起草课程</h2>
        <label>教学意图<textarea class="text-field" data-lesson-intent maxlength="4000" rows="3"
          placeholder="例如：让学生用 Rust 读取记录文件，按指定字段降序排序，再把结果写到目标文件。">${esc(lessonIntent)}</textarea></label>
        <button type="button" data-lesson-generate>生成整课预览</button>
        <div data-lesson-preview aria-live="polite"></div>
      </section>
      <div class="actions"><button type="button" data-edit-question>打开题目编辑器</button>
        <button type="button" data-prep>AI 起草一组题</button></div>
      <label>课程名称<input class="text-field" name="title" value="${esc(plan.title)}" maxlength="100" required></label>
      <section class="course-canvas" aria-label="课程编排画布">
      <div class="course-canvas-palette"><h2>添加内容</h2>
      ${[['read','知识点讲解'],['manual','动手题'],['debug','改错'],['transfer','独立变式'],['predict','预测验收'],['code','Rust 自动验收']].map(([kind,label])=>
        `<button type="button" data-add="${kind}" draggable="true" ${plan.steps.length>=8||kind==='predict'&&plan.steps.some(step=>step.kind==='predict')?'disabled':''}>${label}</button>`).join('')}
      <p class="muted">点击添加，或拖到主线的某张卡片前。</p></div>
      <ol class="course-steps course-canvas-track" data-drop-step="${plan.steps.length}">${plan.steps.map((step,index)=>`<li data-drop-step="${index}">
        <div class="course-step-heading">
          <button type="button" class="course-grip" draggable="true" data-drag-step="${index}" aria-label="拖动第 ${index+1} 步" title="拖动排序">↕</button>
          <strong>${step.role==='transfer'?'独立变式':step.activity==='debug'?'改错':kindNames[step.kind]} · ${esc(step.title)}</strong>
        </div>
        <section id="card-ai-${index}" class="course-card-ai" popover data-card-ai="${index}" aria-labelledby="card-ai-title-${index}">
          <div class="course-card-ai-header"><h3 id="card-ai-title-${index}">AI 起草</h3>
            <button type="button" popovertarget="card-ai-${index}" popovertargetaction="hide" aria-label="关闭 AI 浮层">关闭</button></div>
          <label>编程语言（选填）<input class="text-field" name="language${index}" maxlength="40"
            value="${esc(step.language||(step.kind==='code'?'Rust':''))}" placeholder="例如 Rust"></label>
          <label>本次要求（选填）<textarea class="text-field" data-ai-brief maxlength="1200" rows="2" placeholder="知识点、学员基础或要观察的错误"></textarea></label>
          ${index?`<label>引用前面的卡片（选填）<select class="text-field" data-ai-reference>
            <option value="">无</option>${plan.steps.slice(0,index).map((prior,i)=>option(i,prior.title)).join('')}</select></label>`:''}
          <button type="button" data-ai-generate>生成预览</button>
          <div data-ai-preview aria-live="polite"></div>
        </section>
        <details ${step.text?'':'open'}><summary>编辑题面和内容</summary>
        ${aiField(index,'title','步骤名称',`<input id="field-title-${index}" class="text-field" name="title${index}" value="${esc(step.title)}" maxlength="100" required>`)}
        ${aiField(index,'text',step.kind==='manual'?'题面':'给学生的说明',`<textarea id="field-text-${index}" class="text-field" name="text${index}" maxlength="2000" rows="${step.kind==='manual'?5:2}">${esc(step.text)}</textarea>`)}
        ${step.kind==='read'?`<label class="course-checkbox"><input type="checkbox" name="example${index}" ${step.example?'checked':''}>附上本课原始 Rust 示例</label>
        <p class="muted">学生阅读后点「下一步」。发布前请填写说明或附上示例。</p>`:
        step.kind==='predict'?`${aiField(index,'prediction','完整预测题',`<select id="field-prediction-${index}" class="text-field" name="questionId">
          <option value="">Rust 首课模板题</option>${model.questions.map(item=>option(item.id,item.fields.title)).join('')}</select>`)}
          <details><summary>查看题目和答案</summary><p>${esc(question?.prompt||catalog.question)}</p>
          <p>标准答案为 <strong>${esc(predictionAnswer?.label)}</strong>。</p></details>`:
        step.kind==='manual'?`${aiField(index,'criteria','验收项（每行一项）',`<textarea id="field-criteria-${index}" class="text-field" name="criteria${index}" maxlength="2000" rows="3">${esc(step.criteria)}</textarea>`)}
        <p class="muted">学员提交作品后，教师可以标记未通过的验收项。</p>`:codeFields(step,index)}
        ${['manual','code'].includes(step.kind)&&step.role!=='transfer'&&step.origin?.role!=='transfer'?`${aiField(index,'knowledge','知识点讲解',`<textarea id="field-knowledge-${index}" class="text-field" name="knowledge${index}" maxlength="2000" rows="3">${esc(step.knowledge)}</textarea>`)}
          ${aiField(index,'codeExample',step.activity==='debug'?'待修复代码':'代码示例',`<textarea id="field-codeExample-${index}" class="text-field" name="codeExample${index}" maxlength="4000" rows="4" spellcheck="false">${esc(step.codeExample)}</textarea>`)}`:''}
        ${step.kind==='manual'?`<details class="course-case-editor"><summary>自动核对文本输出</summary>
          <label>用例（JSON）<textarea class="text-field" name="cases${index}" rows="5"
            placeholder='[{"name":"降序","input":"2 11 20","expected":"20 11 2"}]'>${esc(typeof step.cases==='string'?step.cases:step.cases?.length?JSON.stringify(step.cases,null,2):'')}</textarea></label>
          ${model.rustFiles?`<label>验证方式<select class="text-field" name="casesMode${index}">
            <option value="">核对学生提交的输出</option>
            <option value="rust-files" ${step.casesMode==='rust-files'?'selected':''}>运行 Rust 程序并检查文件</option>
          </select></label>
          <p class="muted">Rust 文件题从 input.txt 读取，写入 output.txt。每条用例单独运行。</p>`:''}
          <p class="muted">教师可查看逐项结果和学生作品，再确认验收。</p>
          <label>参考实现（Rust 源码或 JSON 输出数组）<textarea class="text-field" rows="2" data-case-reference></textarea></label>
          <label>常见错误实现（Rust 源码或 JSON 输出数组）<textarea class="text-field" rows="2" data-case-incorrect></textarea></label>
          <button type="button" data-case-trial="${index}">试验核对逻辑</button>
          <p data-case-result role="status"></p></details>`:''}
        </details>
        ${step.remediation?`<fieldset class="course-branch">
          <legend>未通过 → 补练 → 回原题</legend>
          <label>触发的验收项<input class="text-field" name="branch-trigger${index}" list="branch-items${index}" maxlength="2000" value="${esc(step.remediation.trigger)}"></label>
          <datalist id="branch-items${index}">${(step.criteria||'').split('\n').map(line=>line.trim()).filter(Boolean).map(line=>option(line,line)).join('')}</datalist>
          ${aiField(index,'branch-title','补练名称',`<input id="field-branch-title-${index}" class="text-field" name="branch-title${index}" maxlength="100" value="${esc(step.remediation.title)}">`)}
          ${aiField(index,'branch-text','补练题面',`<textarea id="field-branch-text-${index}" class="text-field" name="branch-text${index}" maxlength="2000" rows="2">${esc(step.remediation.text)}</textarea>`)}
          ${aiField(index,'branch-criteria','补练验收项',`<textarea id="field-branch-criteria-${index}" class="text-field" name="branch-criteria${index}" maxlength="2000" rows="2">${esc(step.remediation.criteria)}</textarea>`)}
          <button type="button" data-remove-branch="${index}">移除补练</button></fieldset>`:
          step.kind==='manual'?`<button type="button" data-add-branch="${index}">添加条件补练</button>`:''}
        <div class="actions"><button type="button" data-shift="-1" data-index="${index}" ${index===0?'disabled':''}>上移</button>
        <button type="button" data-shift="1" data-index="${index}" ${index===plan.steps.length-1?'disabled':''}>下移</button>
        <button type="button" data-remove="${index}">移除步骤</button></div></li>`).join('')}<li class="course-drop-end" data-drop-step="${plan.steps.length}">拖到这里，添加在主线末尾</li></ol>
      </section>
      <div class="actions">
        <button type="button" data-preview ${plan.steps.length?'':'disabled'}>学生预览</button><button type="submit" value="save">保存草稿</button>
        <button class="primary" type="submit" value="publish">发布课程</button></div>
    </fieldset></form></section>
    <section class="panel below-body"><h2>已发布课程</h2>
      ${published.length?`<ul class="course-steps">${published.map(item=>`<li>
        <h3>${esc(item.title)} <span class="muted">第 ${item.number} 版</span></h3>
        <div class="actions">
          <button type="button" data-assign-version="${item.number}" aria-expanded="${item.number===selectedVersion}">${item.number===selectedVersion?'收起分配':'分配学员'}</button>
          <button type="button" data-version-action="edit-version" data-version="${item.number}">编辑</button>
          <button type="button" data-version-action="archive-version" data-version="${item.number}">归档</button>
          <button type="button" data-version-action="delete-version" data-version="${item.number}">删除</button>
        </div>
        ${item.number===selectedVersion?`<form data-course-assign><fieldset class="course-fieldset">
          <legend>分配第 ${item.number} 版</legend>
          <div data-course-learners></div><div class="actions"><button class="primary" type="submit" disabled>分配给所选学员</button></div>
        </fieldset></form>`:''}
      </li>`).join('')}</ul>`:'<p>目前没有可分配的课程。</p>'}
      ${[[archived,'已归档'],[deleted,'已删除']].map(([items,label])=>items.length?`<details>
        <summary>${label}（${items.length}）</summary>${items.map(item=>`<div class="actions">
          <span>${esc(item.title)} · 第 ${item.number} 版</span>
          <button type="button" data-version-action="restore-version" data-version="${item.number}">${item.status==='deleted'?'恢复到归档':'取消归档'}</button>
          ${item.status==='archived'?`<button type="button" data-version-action="edit-version" data-version="${item.number}">编辑</button>
            <button type="button" data-version-action="delete-version" data-version="${item.number}">删除</button>`:''}
        </div>`).join('')}</details>`:'').join('')}</section>
    ${model.reviews?.length?`<section class="panel below-body"><h2>待验收的作品</h2>${model.reviews.map((item,index)=>`
      <form class="course-fieldset" data-review="${index}">
        <h3>${esc(item.title)} · ${esc(learners.find(student=>student.id===item.student)?.name)}</h3>
        <p class="course-note">验收规则：${esc(item.criteria)}</p>${item.checks?.length?`<p>文本输出核对：${item.checks.map(check=>esc(check.name)+' '+esc(check.reason||(check.passed?'匹配':'不匹配'))).join('；')}</p>`: ''}<pre class="pi-log">${esc(item.response)}</pre>
        ${item.items?.length?`<fieldset><legend>标记未通过的验收项</legend>${item.items.map((rule,index)=>
          `<label class="course-checkbox"><input type="checkbox" name="failed" value="${index}">${esc(rule)}${rule===item.trigger?'（触发补练）':''}</label>`).join('')}</fieldset>`:''}
        <label>反馈<textarea class="text-field" name="feedback" maxlength="1000" rows="2"></textarea></label>
        <div class="actions"><button type="submit" value="passed">通过</button>
        <button type="submit" value="revise">退回修改</button></div>
      </form>`).join('')}</section>`:''}
    <section class="panel below-body"><h2>学员进度</h2>${progress.length?progress.map(item=>`<p>
      <strong>${esc(learners.find(student=>student.id===item.student)?.name)}</strong> · ${esc(item.title)} · 第 ${item.version} 版 ·
      ${item.done}/${item.total} 步 ${item.next?'· '+esc(item.next):'· 已完成'}</p>`).join(''):'<p>课程分配后可在这里查看进度。</p>'}</section>`;
    const form=content.querySelector('[data-course-draft]');
    const lessonInput=form.querySelector('[data-lesson-intent]');
    const lessonPreview=form.querySelector('[data-lesson-preview]');
    lessonInput.oninput=()=>{lessonIntent=lessonInput.value;};
    form.querySelector('[data-lesson-generate]').onclick=()=>{
      lessonIntent=lessonInput.value.trim();
      if(!lessonIntent){status('请先写一段教学意图。');lessonInput.focus();return;}
      lessonPreview.replaceChildren();
      perform(async()=>{
        const draft=await request('draft-lesson',{intent:lessonIntent});
        lessonPreview.innerHTML=`<h3>${esc(draft.plan.title)}</h3><p class="course-note">${esc(draft.reason)}</p>
          ${draft.review.length?`<h4>请教师确认</h4><ul>${draft.review.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:''}
          <ol>${draft.plan.steps.map(step=>`<li><details open><summary>${esc(step.title)}</summary>
            <p class="course-note">${esc(step.text)}</p>
            ${step.codeExample?`<pre class="pi-log">${esc(step.codeExample)}</pre>`:''}
            ${step.criteria?`<p class="course-note">验收项\n${esc(step.criteria)}</p>`:''}
            ${step.cases?.length?`<details><summary>验证用例（${step.cases.length}）</summary>${step.cases.map(item=>
              `<p class="course-note">${esc(item.name)}\n输入\n${esc(item.input)}\n预期输出\n${esc(item.expected)}</p>`).join('')}</details>`:''}
          </details></li>`).join('')}</ol>
          <div class="actions"><button type="button" data-lesson-use>采用并填入画布</button>
          <button type="button" data-lesson-discard>丢弃预览</button></div>`;
        lessonPreview.querySelector('[data-lesson-discard]').onclick=()=>lessonPreview.replaceChildren();
        lessonPreview.querySelector('[data-lesson-use]').onclick=()=>{
          if(plan.steps.length&&!window.confirm('采用这份草稿会替换当前画布内容。请先保存需要保留的课程。继续？'))return;
          plan=structuredClone(draft.plan);
          draw();
          content.querySelector('[data-course-draft] [name="title"]')?.focus();
          status('已填入画布。请核对并编辑后再保存或发布。');
        };
        status('整课草稿已生成，请核对后采用。');
      },'正在整理教学意图并起草课程…');
    };
    form.querySelectorAll('[data-case-trial]').forEach(button=>{
      button.onclick=()=>{
        const editor=button.closest('.course-case-editor');
        const result=editor.querySelector('[data-case-result]');
        const index=button.dataset.caseTrial;
        const rust=form.elements.namedItem('casesMode'+index)?.value==='rust-files';
        let reference=editor.querySelector('[data-case-reference]').value;
        let incorrect=editor.querySelector('[data-case-incorrect]').value;
        try{
          if(!rust){reference=JSON.parse(reference);incorrect=JSON.parse(incorrect);}
        }catch {result.textContent='请把两组实际输出填写为 JSON 字符串数组。';return;}
        const cases=form.elements.namedItem('cases'+button.dataset.caseTrial).value;
        perform(async()=>{
          const run=await request(rust?'trial-rust-files':'trial-cases',{cases,reference,incorrect});
          const summary=checks=>checks.map(check=>check.name+' '+(check.reason||(check.passed?'匹配':'不匹配'))).join('；');
          result.textContent=(run.verified?'核对通过。':'请调整用例或检查实际输出。')+
            '参考实现：'+summary(run.reference)+'。常见错误：'+summary(run.incorrect)+'。';
          status('');
        },'正在核对验证用例…');
      };
    });
    content.querySelectorAll('[data-assign-version]').forEach(button=>{
      button.onclick=()=>{
        readForm();
        const version=Number(button.dataset.assignVersion);
        selectedVersion=selectedVersion===version?undefined:version;
        draw();
        content.querySelector('[data-assign-version="'+version+'"]')?.focus();
      };
    });
    content.querySelectorAll('[data-version-action]').forEach(button=>{
      button.onclick=()=>{
        const action=button.dataset.versionAction;
        const version=Number(button.dataset.version);
        if(action==='edit-version'&&!window.confirm('载入这个版本会替换当前编辑区内容。请先保存需要保留的草稿。继续编辑？'))return;
        if(action==='delete-version'&&!window.confirm('删除后将停止新分配，已分配的学员可以继续学习。课程可以从「已删除」恢复。确定删除？'))return;
        readForm();
        perform(async()=>{
          const response=await request(action,{version});
          if(action==='edit-version'){
            plan=structuredClone(response.plan);
            draw();
            content.querySelector('[data-course-draft] [name="title"]')?.focus();
            status('已载入第 '+version+' 版。修改后可发布新版本。');
            return;
          }
          model=response;
          if(version===selectedVersion&&['archive-version','delete-version'].includes(action))selectedVersion=undefined;
          draw();
          status({'archive-version':'课程已归档。','delete-version':'课程已移到「已删除」。','restore-version':'课程已恢复。'}[action]);
        },'正在更新课程…');
      };
    });
    content.querySelectorAll('[data-review]').forEach(review=>{
      review.onsubmit=event=>{
        event.preventDefault();
        const {id,revision,items,trigger,inRemediation}=model.reviews[Number(review.dataset.review)];
        const decision=event.submitter?.value;
        const feedback=review.elements.feedback.value;
        const failed=new FormData(review).getAll('failed').map(Number);
        readForm();
        perform(async()=>{
          model=await request('review-manual',{id,revision,decision,feedback,failed});
          draw();
          status(decision==='passed'?(inRemediation?'补练通过，学员将回到原题。':'已验收通过。'):
            failed.some(index=>items[index]===trigger)?'已安排对应补练。':'已退回修改。');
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
    function addStep(kind,index) {
      if(plan.steps.length>=8||kind==='predict'&&plan.steps.some(step=>step.kind==='predict'))return;
      const transfer=kind==='transfer',debug=kind==='debug';
      plan.steps.splice(index,0,{kind:transfer||debug?'manual':kind,
        title:transfer?'独立变式':debug?'改错':kind==='read'?'知识点讲解':kindNames[kind],text:'',
        ...(transfer&&{role:'transfer'}),...(debug&&{activity:'debug'})});
    }
    plan.steps.forEach((step,index)=>{
      if(!step.remediation)return;
      const criteria=form.elements.namedItem('criteria'+index);
      const options=form.querySelector('#branch-items'+index);
      criteria.addEventListener('input',()=>{
        options.replaceChildren(...criteria.value.split('\n').map(line=>line.trim()).filter(Boolean)
          .map(line=>new Option(line,line)));
      });
    });
    form.querySelectorAll('[data-card-ai]').forEach(panel=>{
      const index=Number(panel.dataset.cardAi);
      let target;
      const previewBox=panel.querySelector('[data-ai-preview]');
      form.querySelectorAll('[popovertarget="'+panel.id+'"][data-ai-field]').forEach(button=>{
        button.onclick=()=>{
          target=button.dataset.aiField;
          panel.querySelector('h3').textContent='AI 起草 · '+button.dataset.aiLabel;
          previewBox.replaceChildren();
        };
      });
      panel.querySelector('[data-ai-generate]').onclick=()=>{
        readForm();
        const step=plan.steps[index];
        const selectedTarget=target;
        const brief=panel.querySelector('[data-ai-brief]').value.trim();
        const referenceIndex=panel.querySelector('[data-ai-reference]')?.value;
        const reference=referenceIndex?plan.steps[Number(referenceIndex)]:null;
        const question=reference?.kind==='predict'?model.questions.find(item=>item.id===plan.questionId)?.fields:null;
        const {kind,title,text,criteria,knowledge,codeExample,concept,starter,remediation}=step;
        const card={kind,title,text,criteria,knowledge,codeExample,concept,starter,remediation,language:step.language,
          activity:step.role==='transfer'||step.origin?.role==='transfer'?'transfer':step.activity};
        previewBox.replaceChildren();
        perform(async()=>{
          const {value}=await request('draft-field',{target:selectedTarget,card,brief,...(reference&&{reference:{
            title:reference.title,text:reference.text||question?.prompt,codeExample:reference.codeExample||question?.snippet}})});
          const isPrediction=selectedTarget==='prediction';
          const preview=isPrediction?`${value.title}\n\n${value.prompt}\n\n${value.snippet}\n\n${value.choices.map(({id,label})=>id+'. '+label).join('\n')}\n\n正确选项 ${value.answer}\n${value.explanation}`:value;
          previewBox.innerHTML=`<h4>AI 草稿</h4><pre class="pi-log">${esc(preview)}</pre>
            <div class="actions"><button type="button" data-ai-apply>${isPrediction?'保存并采用预测题':'采用到所选字段'}</button>
              <button type="button" data-ai-discard>丢弃</button></div>`;
          previewBox.querySelector('[data-ai-discard]').onclick=()=>previewBox.replaceChildren();
          previewBox.querySelector('[data-ai-apply]').onclick=()=>{
            if(isPrediction){
              readForm();
              perform(async()=>{
                model=await request('save-question',{question:value});
                plan.questionId=model.savedQuestion;
                draw();
                const picker=content.querySelector('[name="questionId"]');
                if(picker){picker.closest('details').open=true;picker.focus();}
                status('已采用预测题，发布课程后学生才能看到。');
              },'正在保存预测题…');
              return;
            }
            const input=form.elements.namedItem(selectedTarget+index);
            input.value=value;
            input.dispatchEvent(new Event('input',{bubbles:true}));
            previewBox.replaceChildren();
            panel.hidePopover();
            for(let container=input.closest('details');container;container=container.parentElement.closest('details'))container.open=true;
            input.focus();
            status('已填入所选字段。');
          };
          status('AI 草稿已生成，请核对后采用。');
        },'正在起草当前卡片的所选字段…');
      };
    });
    let drag;
    form.ondragstart=event=>{
      const button=event.target.closest('[draggable="true"]');
      if(!button||button.disabled)return;
      drag=button.dataset.add?{kind:button.dataset.add}:{index:Number(button.dataset.dragStep)};
      event.dataTransfer.setData('text/plain','course-step');
    };
    form.ondragend=()=>{drag=undefined;};
    form.ondragover=event=>{if(drag&&event.target.closest('[data-drop-step]'))event.preventDefault();};
    form.ondrop=event=>{
      const target=event.target.closest('[data-drop-step]');
      if(!drag||!target)return;
      event.preventDefault();
      readForm();
      const index=Number(target.dataset.dropStep);
      if(drag.kind)addStep(drag.kind,index);
      else {
        const [step]=plan.steps.splice(drag.index,1);
        plan.steps.splice(index-(drag.index<index?1:0),0,step);
      }
      drag=undefined;
      draw();
    };
    form.onclick=event=>{
      const button=event.target.closest('button');
      if(!button||button.type==='submit'||button.closest('[data-card-ai],.course-lesson-draft,.course-case-editor')||button.hasAttribute('popovertarget'))return;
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
      if(button.hasAttribute('data-preview')){editing=false;preview=0;previewRemediation=false;}
      if(button.dataset.add)addStep(button.dataset.add,plan.steps.length);
      if(button.hasAttribute('data-add-branch')){
        const step=plan.steps[Number(button.dataset.addBranch)];
        step.remediation={title:'补练',text:'',criteria:'',trigger:(step.criteria||'').split('\n').map(line=>line.trim()).filter(Boolean)[0]||''};
      }
      if(button.hasAttribute('data-remove-branch'))delete plan.steps[Number(button.dataset.removeBranch)].remediation;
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
        if(action==='publish')selectedVersion=undefined;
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
      ${assignment.inRemediation?'<p class="muted">当前补练 · 通过后回到原题</p>':''}
      ${step?`<form><fieldset class="course-fieldset">${stepContent(step,model.catalog,assignment.code,assignment.question,assignment.codeBrief,assignment.submission)}
        ${assignment.casesMode==='rust-files'?'<p>请粘贴完整 Rust 源码。程序从 input.txt 读取，写入 output.txt。</p>':''}
        ${assignment.cases?.map((item,i)=>`<label>${esc(item.name)}<span class="course-note">输入\n${esc(item.input)}</span>
          ${assignment.casesMode==='rust-files'?'':`<textarea class="text-field" name="output" maxlength="3000" rows="2" ${assignment.submission?.status==='pending'?'readonly':''}>${esc(assignment.submission?.outputs?.[i])}</textarea>`}
          ${assignment.submission?.checks?.[i]?`<span>${esc(assignment.submission.checks[i].reason||(assignment.submission.checks[i].passed?'输出匹配':'输出不匹配'))}</span>`:''}</label>`).join('')||''}
        <div class="actions"><button type="submit" class="primary" ${assignment.submission?.status==='pending'?'disabled':''} value="${assignment.casesMode==='rust-files'?'run-rust-files':step.kind==='code'?'run':step.kind}">${{read:'下一步',predict:'检查预测',code:'验收代码',manual:assignment.submission?.status==='pending'?'等待教师核对':assignment.casesMode==='rust-files'?'运行并提交验收':'提交教师验收'}[step.kind]}</button>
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
      const values=new FormData(form);
      const fields=Object.fromEntries(values);
      delete fields.output;
      if(assignment.cases?.length&&assignment.casesMode!=='rust-files')fields.outputs=values.getAll('output');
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
        status(action==='save-code'?'代码草稿已保存。':['manual','run-rust-files'].includes(action)?'已提交，等待教师核对。':'');
      },action==='run'?'正在编译并验收代码…':'');
    };
  }
  draw();
}
