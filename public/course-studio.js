import {apiFetch} from './account-api.js';
import {bindCodeEditor} from './code-editor.js';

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

async function request(action,fields={}, options={}) {
  const response=await apiFetch('/api/course-studio',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({action,...fields}),...options});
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

function stepContent(step,catalog,code,question,codeBrief=catalog.codeBrief,submission,fileExercise=false) {
  const prompt=question?.prompt||catalog.question;
  const choices=question?.choices||catalog.choices;
  const exampleInHelp=fileExercise&&step.activity!=='debug'&&step.codeExample;
  const criteriaInHelp=fileExercise&&step.criteria;
  const hasHelp=step.knowledge||exampleInHelp||criteriaInHelp;
  return `<div class="course-step-heading"><h2 tabindex="-1">${esc(step.title)}</h2>
    ${hasHelp?`<button type="button" class="course-knowledge-trigger" popovertarget="course-knowledge" aria-label="查看题目补充说明">？</button>
      <aside id="course-knowledge" class="course-knowledge" popover aria-labelledby="course-knowledge-title">
        <h3 id="course-knowledge-title">题目补充说明</h3>
        ${step.knowledge?`<h4>知识点讲解</h4><p class="course-note">${esc(step.knowledge)}</p>`:''}
        ${exampleInHelp?`<h4>参考示例</h4><pre class="pi-log">${esc(exampleInHelp)}</pre>`:''}
        ${criteriaInHelp?`<h4>验收规则</h4><p class="course-note">${esc(criteriaInHelp)}</p>`:''}
        <button type="button" popovertarget="course-knowledge" popovertargetaction="hide">关闭</button>
      </aside>`:''}</div>${!fileExercise&&step.codeExample?`<details ${step.activity==='debug'?'open':''}><summary>${step.activity==='debug'?'待修复代码':'查看代码示例'}</summary>
      <pre class="pi-log">${esc(step.codeExample)}</pre></details>`:''}${step.kind==='manual'?`<section>
        <h3>题目</h3>${step.text?`<p class="course-note">${esc(step.text)}</p>`:'<p>这个版本还没有题面，请向教师确认任务。</p>'}
      </section>`:step.text?`<p class="course-note">${esc(step.text)}</p>`:''}${
    step.kind==='read'?(step.example?example(catalog.starter):''):
    step.kind==='predict'?`${question?`<pre class="pi-log">${esc(question.snippet)}</pre>`:example(catalog.starter)}
      <label>${esc(prompt)}<select class="text-field" name="answer" required>
      <option value="">请选择一个答案</option>${choices.map(choice=>option(choice.id,choice.label)).join('')}</select></label>`:
    step.kind==='manual'?`${fileExercise?'':`<section><h3>验收规则</h3><p class="course-note">${esc(step.criteria)}</p></section>`}
      ${submission?.feedback?`<p class="course-note">教师意见：${esc(submission.feedback)}</p>`:''}
      ${fileExercise?'':`<label>作品或结果<textarea class="text-field" name="response" rows="8" maxlength="12000" required
        ${submission?.status==='pending'?'readonly':''}>${esc(submission?.response)}</textarea></label>`}`:
    `<p>${esc(codeBrief)}</p><label>src/lib.rs<textarea class="text-field" name="code" rows="16" spellcheck="false"
      autocapitalize="off" autocomplete="off">${esc(code??catalog.starter)}</textarea></label>`}`;
}

export async function showCourseStudio(app,teacher) {
  app.innerHTML=`<main class="account-page course-studio ${teacher?'course-authoring-shell':''}">
    <nav class="actions" aria-label="工作台导航"><a href="/?account=1">${teacher?'我的学生':'我的账号'}</a></nav>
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

function bindCourseCases(list,form) {
  const backing=form.elements.namedItem('cases'+list.dataset.caseList);
  let cases;
  try {cases=JSON.parse(backing.value||'[]');if(!Array.isArray(cases))throw new Error();}
  catch {
    list.textContent='原草稿的用例格式无法读取，可以在下方修复。';
    backing.hidden=false;
    backing.addEventListener('change',()=>bindCourseCases(list,form),{once:true});
    return;
  }
  backing.hidden=true;
  const draw=()=>{
    list.innerHTML=`<h3>测试用例</h3>${cases.map((item,index)=>`<section class="course-case-card" data-case-row="${index}">
      <header><strong>用例 ${index+1}</strong><button type="button" data-case-remove>移除</button></header>
      <label>名称<input class="text-field" data-case-key="name" maxlength="100" value="${esc(item?.name)}"></label>
      <div class="course-case-columns">${[['input','输入'],['expected','预期输出']].map(([key,label])=>
        `<label>${label}<textarea class="text-field" rows="3" maxlength="1500" data-case-key="${key}">${esc(item?.[key])}</textarea></label>`).join('')}</div>
      </section>`).join('')}<button type="button" data-case-add ${cases.length>=4?'disabled':''}>添加用例</button>`;
  };
  const save=()=>{
    backing.value=JSON.stringify(cases);
    backing.dispatchEvent(new Event('input',{bubbles:true}));
  };
  list.oninput=event=>{
    const key=event.target.dataset.caseKey;
    if(!key)return;
    const index=Number(event.target.closest('[data-case-row]').dataset.caseRow);
    cases[index]={...cases[index],[key]:event.target.value};
    save();
  };
  list.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.hasAttribute('data-case-add')&&cases.length<4)cases.push({name:'新用例',input:'',expected:''});
    else if(button.hasAttribute('data-case-remove'))cases.splice(Number(button.closest('[data-case-row]').dataset.caseRow),1);
    else return;
    save();
    draw();
  };
  draw();
}

function showCourseRoutes(content,initial,perform,status,update,back) {
  let model=initial,editing;
  const empty=()=>({title:'',versions:[]});
  function draw() {
    const routes=model.routes??[];
    const versions=model.versions.filter(version=>version.status==='published');
    const choices=versions.filter(version=>!editing?.versions.includes(version.number));
    const courseLabel=number=>{
      const course=model.versions.find(item=>item.number===number);
      return course?`${course.title} · 第 ${number} 版${course.status==='published'?'':'（'+(course.status==='archived'?'已归档':'已删除')+'）'}`:`课程第 ${number} 版`;
    };
    content.innerHTML=`<section class="panel below-body"><div class="actions">
      <button type="button" data-route-back>返回课程编排</button><button type="button" data-route-new>＋ 新建学习路线</button>
      </div><h2>学习路线</h2>
      ${editing?`<form data-route-form><fieldset class="course-fieldset">
        <label>路线名称<input class="text-field" name="title" value="${esc(editing.title)}" maxlength="100" required></label>
        <ol class="course-steps">${editing.versions.map((number,index)=>`<li><strong>${esc(courseLabel(number))}</strong>
          <div class="actions">
          <button type="button" data-route-shift="-1" data-index="${index}" ${index===0?'disabled':''}>前移</button>
          <button type="button" data-route-shift="1" data-index="${index}" ${index===editing.versions.length-1?'disabled':''}>后移</button>
          <button type="button" data-route-unlink="${index}">从路线移除</button></div></li>`).join('')}</ol>
        ${editing.versions.length>=20?'<p role="status">这条路线已达到 20 门课程上限。移除一门后可以继续添加。</p>':
          choices.length?`<div class="actions"><label>添加已发布课程<select class="text-field" name="course">
            <option value="">选择课程</option>${choices.map(item=>option(item.number,courseLabel(item.number))).join('')}</select></label>
            <button type="button" data-route-add>添加课程</button></div>`:
          versions.length?'<p role="status">所有可选的已发布课程都已加入这条路线。</p>':
          '<p role="status">还没有已发布的课程。可以先保存路线，发布课程后再回来添加。</p>'}
        <div class="actions"><button type="submit" class="primary">保存路线</button><button type="button" data-route-cancel>取消</button></div>
      </fieldset></form>`:''}
      ${routes.length?`<ul class="course-steps">${routes.map(route=>`<li>
        <h3>${esc(route.title)}</h3>
        ${route.versions.length?`<ol>${route.versions.map(number=>`<li>${esc(courseLabel(number))}</li>`).join('')}</ol>`:'<p>暂无课程。发布课程后可在编辑路线中加入。</p>'}
        <div class="actions"><button type="button" data-route-edit="${esc(route.id)}">编辑路线</button>
          <button type="button" data-route-delete="${esc(route.id)}">移除路线</button></div>
</li>`).join('')}</ul>`:'<p>暂无学习路线。可先创建路线，稍后加入课程。</p>'}
    </section>`;
    content.querySelector('[data-route-back]').onclick=back;
    content.querySelector('[data-route-new]').onclick=()=>{editing=empty();draw();};
    content.querySelectorAll('[data-route-edit]').forEach(button=>{
      button.onclick=()=>{editing=structuredClone(routes.find(route=>route.id===button.dataset.routeEdit));draw();};
    });
    content.querySelectorAll('[data-route-delete]').forEach(button=>{
      button.onclick=()=>{
        if(!confirm('移除这条学习路线？学生已认领的课程仍可学习。'))return;
        perform(async()=>{
          model=await request('remove-route',{id:button.dataset.routeDelete});
          update(model);
          if(editing?.id===button.dataset.routeDelete)editing=undefined;
          draw();status('路线已移除。');
        },'正在移除路线…');
      };
    });
    const form=content.querySelector('[data-route-form]');
    if(!form)return;
    const read=()=>{editing.title=form.elements.title.value;};
    form.onclick=event=>{
      const button=event.target.closest('button');
      if(!button||button.type==='submit')return;
      read();
      if(button.hasAttribute('data-route-cancel'))editing=undefined;
      if(button.hasAttribute('data-route-add')){
        const version=Number(form.elements.course.value);
        if(!version){form.elements.course.focus();return;}
        editing.versions.push(version);
      }
      if(button.hasAttribute('data-route-unlink'))editing.versions.splice(Number(button.dataset.routeUnlink),1);
      if(button.dataset.routeShift){
        const from=Number(button.dataset.index),to=from+Number(button.dataset.routeShift);
        [editing.versions[from],editing.versions[to]]=[editing.versions[to],editing.versions[from]];
      }
      draw();
    };
    form.onsubmit=event=>{
      event.preventDefault();
      read();
      perform(async()=>{
        model=await request('save-route',editing);
        update(model);editing=undefined;draw();status('路线已保存。');
      },'正在保存路线…');
    };
  }
  draw();
}

function withModules(plan) {
  if(plan.modules) return structuredClone(plan);
  const id='module-initial';
  return {...structuredClone(plan),modules:[{id,title:'模块 1',...(plan.intent&&{intent:plan.intent})}],
    steps:plan.steps.map(step=>({...step,moduleId:id}))};
}

function showTeacher(content,initial,perform,status) {
  let model=initial,plan=withModules(model.hasDraft===false?{title:'',steps:[]}:model.plan);
  let preview=-1,editing=true,previewRemediation=false,activeStep=0,activeModule=plan.modules[0]?.id;
  let editingRoutes=false,editingStep=false;
  let editingQuestion=false, questionId='';
  let editingPrep=false;
  let saveTimer, pendingDraft, saveInFlight, saveMessage='',draftSaveError,undoCount=model.draftUndoCount||0;
  const prep={input:{concept:plan.steps.find(step=>step.concept)?.concept||''},model:null,tab:'input',
    candidateIds:{},activeRoles:{},selections:{},busy:false};
  const moduleSteps=id=>plan.steps.flatMap((step,index)=>step.moduleId===id?[index]:[]);
  function orderSteps(selected) {
    plan.steps=plan.modules.flatMap(module=>plan.steps.filter(step=>step.moduleId===module.id));
    if(selected)activeStep=plan.steps.indexOf(selected);
  }
  function selectModule(id) {
    activeModule=id;
    activeStep=moduleSteps(id)[0]??-1;
  }
  function draftStatus(message) {
    saveMessage=message;
    const element=content.querySelector('[data-draft-status]');
    if(element)element.textContent=message;
    const undo=content.querySelector('[data-draft-undo]');
    if(undo)undo.disabled=!(undoCount||pendingDraft||saveInFlight);
  }
  function saveDraft(immediate=false) {
    pendingDraft=structuredClone(plan);
    clearTimeout(saveTimer);
    draftStatus('草稿待保存');
    if(immediate)return flushDraft();
    saveTimer=setTimeout(flushDraft,450);
  }
  function flushDraft() {
    clearTimeout(saveTimer);
    if(saveInFlight)return saveInFlight;
    if(!pendingDraft)return Promise.resolve();
    saveInFlight=(async()=>{
      while(pendingDraft){
        const snapshot=pendingDraft;
        pendingDraft=undefined;
        draftStatus('正在保存草稿…');
        try {
          const keepalive=new TextEncoder().encode(JSON.stringify(snapshot)).length<60000;
          const saved=await request('save',{plan:snapshot},{keepalive});
          undoCount=saved.draftUndoCount||0;
          draftSaveError=undefined;
          draftStatus('草稿已自动保存');
        } catch(error) {
          draftSaveError=error;
          if(!pendingDraft)draftStatus('草稿未保存：'+error.message);
        }
      }
    })().finally(()=>{saveInFlight=undefined;draftStatus(saveMessage);});
    return saveInFlight;
  }

  function defaultExecution(step,scope=plan.runtimeScope) {
    if(step.kind!=='manual'||!Object.keys(model.runtimes||{}).length)return step;
    const runtime=scope||Object.entries(model.runtimes).find(([id,{label}])=>
      [id,label.toLowerCase()].includes(step.language?.trim().toLowerCase()))?.[0];
    return {...step,casesMode:step.casesMode==='rust-files'&&runtime==='rust'&&model.rustFiles?'rust-files':'program',...(runtime&&{runtime})};
  }

  function readForm() {
    const form=content.querySelector('[data-course-draft]');
    if(!form || !editing)return;
    const values=new FormData(form);
    plan={...plan,title:values.get('title'),modules:plan.modules.map(module=>({
      ...module,...(module.id===activeModule&&{title:values.get('moduleTitle')??module.title,
        intent:values.get('moduleIntent')??module.intent})})),questionId:values.get('questionId')||'',steps:plan.steps.map((step,index)=>({...step,
      ...(step.kind==='manual'&&{starter:values.get('taskStarter'+index)||'',
        reference:values.get('reference'+index)||'',incorrect:values.get('incorrect'+index)||''}),
      title:values.get('title'+index),text:values.get('text'+index),language:values.get('language'+index)||'',example:values.has('example'+index),
      ...(['manual','code'].includes(step.kind)&&{knowledge:values.get('knowledge'+index)||'',
        codeExample:values.get('codeExample'+index)||''}),
      ...(step.remediation&&{remediation:Object.fromEntries(['title','text','criteria','trigger'].map(field=>
        [field,values.get('branch-'+field+index)]))}),
      ...(step.kind==='manual'&&{criteria:values.get('criteria'+index),cases:values.get('cases'+index)||undefined,casesMode:values.get('casesMode'+index)??(values.has('runtime'+index)?'program':step.casesMode),runtime:values.get('runtime'+index)??step.runtime}),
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
        if(use){plan.questionId=questionId;editingQuestion=false;saveDraft(true);draw();}
        else drawQuestion();
        status(use?'题目已加入课程草稿。':'题目已保存到题库。');
      },'正在保存题目…');
    };
  }
  function draw() {
    const {catalog,learners,progress,versions}=model;
    if(!plan.modules.some(module=>module.id===activeModule))selectModule(plan.modules[0]?.id);
    const indices=moduleSteps(activeModule);
    if(!indices.includes(activeStep))activeStep=indices[0]??-1;
    const activeModuleIndex=plan.modules.findIndex(module=>module.id===activeModule);
    const currentModule=plan.modules[activeModuleIndex];
    if(activeStep<0)editingStep=false;
    const materials=model.materials??[];
    const reusable=materials.filter(item=>item.kind==='module'?plan.modules.length<8:currentModule&&indices.length<8);
    const end=indices.length?indices.at(-1)+1:plan.modules.slice(0,activeModuleIndex)
      .reduce((count,module)=>count+moduleSteps(module.id).length,0);
    if(editingRoutes){
      showCourseRoutes(content,model,perform,status,updated=>{model=updated;},()=>{editingRoutes=false;draw();});
      return;
    }
    const published=versions.filter(item=>item.status==='published');
    const archived=versions.filter(item=>item.status==='archived');
    const deleted=versions.filter(item=>item.status==='deleted');
    if(editingPrep){
      showPrep(content,prep,model.codeChecks,perform,status,()=>{editingPrep=false;status('');draw();},(candidate,roles)=>{
        if(!activeModule||indices.length+roles.length>8){status('每个模块最多八道题。');return;}
        plan.steps.splice(end,0,...roles.map(role=>{
          const task=candidate[role];
          const text=task.example?task.instructions+'\n\n示例\n'+task.example:task.instructions;
          return defaultExecution({kind:'manual',moduleId:activeModule,role,title:task.title,text,criteria:task.acceptance});
        }));
        editingPrep=false;
        saveDraft(true);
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
      const rustFiles=step.casesMode==='rust-files';
      const program=step.casesMode==='program';
      const runtime=program?model.runtimes?.[step.runtime]:undefined;
      const running=rustFiles||program;
      let cases=[];
      if(running){
        try {
          const value=typeof step.cases==='string'?JSON.parse(step.cases):step.cases;
          if(Array.isArray(value))cases=value.filter(item=>item&&typeof item.input==='string'&&typeof item.expected==='string');
        }catch {}
      }
      content.innerHTML=`<section class="panel below-body"><div class="actions">
        <button type="button" data-edit>返回题目</button><span>${esc(plan.modules.find(module=>module.id===mainTask.moduleId)?.title)} · 学生预览 · ${preview+1} / ${plan.steps.length}</span></div>
        ${stepContent(step,catalog,step.starter||check?.starter,question,check?.brief,undefined,running)}
        ${running?`<fieldset class="course-fieldset">
          ${rustFileWorkbench({cases:cases.length?cases:[{name:'运行程序',input:''}],casesMode:step.casesMode,runtime},
            step.starter|| (step.activity==='debug'&&step.codeExample)||runtime?.starter|| (program&&runtime?'':defaultRustSource),false,
            `<button type="button" class="primary" data-preview-run ${(program?!runtime:!cases.length||!model.rustFiles)?'disabled':''}>编译运行</button>`)}
          ${program&&!runtime?'<p>请回到编排选择运行语言。</p>':rustFiles&&!cases.length?'<p>请回到编排，添加至少一条验证用例。</p>':''}</fieldset>`:''}
        <div class="actions">${mainTask.remediation?`<button type="button" data-preview-branch>${previewRemediation?'返回原题':'预览未通过后的补练'}</button>`:''}
        <button type="button" data-prev ${preview===0?'disabled':''}>上一步</button>
        <button type="button" data-next ${preview+1===plan.steps.length?'disabled':''}>下一步</button></div></section>`;
      if(running){
        const editor=content.querySelector('#course-rust-source');
        bindCodeEditor(editor);
        const sample=cases.length?cases:[{name:'运行程序',input:''}];
        const updateFiles=bindCourseFileNavigation(content.querySelector('.course-rust-workbench'));
        let previewChecks;
        const renderRun=checks=>{
          previewChecks=checks;
          const state={cases:sample,casesMode:step.casesMode,fileDraft:{checks}};
          content.querySelector('[data-file-results]').innerHTML=rustFileResults(state,true);
          updateFiles(state);
        };
        updateFiles({cases:sample,casesMode:step.casesMode});
        editor.addEventListener('input',()=>{if(previewChecks)renderRun();});
        content.querySelector('[data-preview-run]').onclick=()=>perform(async()=>{
          const {checks}=await request(program?'preview-program':'preview-rust-files',{cases,runtime:step.runtime,reference:editor.value});
          renderRun(checks);
          status('预览运行完成。');
        },'正在编译并运行预览代码…');
      }
      content.querySelector('[data-edit]').onclick=()=>{editing=true;draw();};
      content.querySelector('[data-prev]').onclick=()=>{preview--;previewRemediation=false;draw();};
      const branch=content.querySelector('[data-preview-branch]');
      if(branch)branch.onclick=()=>{previewRemediation=!previewRemediation;draw();};
      content.querySelector('[data-next]').onclick=()=>{preview++;previewRemediation=false;draw();};
      return;
    }
    const saveStatus=`<span data-draft-status role="status">${esc(saveMessage)}</span>`;
    const moduleComposer=`<section class="course-lesson-draft" aria-label="模块教学意图">
      <div class="course-ai-composer">
        <label for="course-lesson-intent">教学意图</label>
        <span class="course-ai-run">
          <button type="button" data-lesson-generate aria-label="AI 辅助编排"><span aria-hidden="true">▶</span></button>
          <span class="course-ai-run-tip" aria-hidden="true">AI 辅助编排</span>
        </span>
      </div>
      <textarea id="course-lesson-intent" class="text-field" name="moduleIntent" data-lesson-intent maxlength="4000" rows="2"
        placeholder="例如：让学生用 Rust 读取记录文件，按指定字段降序排序，再把结果写到目标文件。">${esc(currentModule?.intent)}</textarea>
      <div data-lesson-preview aria-live="polite"></div>
    </section>`;
    content.innerHTML=`<section class="panel below-body"><form data-course-draft novalidate><fieldset class="course-fieldset">
      <div class="course-editor-toolbar" ${editingStep?'':'hidden'}>
        <button type="button" data-back-outline>← 返回课程</button>
        <div><p class="muted">${esc(plan.title||'未命名课程')} / ${esc(currentModule?.title||'未命名模块')}</p>
        <h2 tabindex="-1" data-question-heading>${esc(plan.steps[activeStep]?.title||'未命名题目')}</h2></div>
        <button type="button" class="primary" data-preview>学生预览</button>
        ${editingStep?saveStatus:''}
      </div>
      <div class="course-outline" ${editingStep?'hidden':''}>
      <div class="actions course-outline-actions">
        <button class="primary" type="submit" value="publish">发布课程</button>
        <button type="button" data-open-routes>学习路线</button>
        <button type="button" data-new-course>新建课程</button>
        <button type="button" data-draft-undo ${undoCount||pendingDraft||saveInFlight?'':'disabled'}>撤销上一步</button>
        ${editingStep?'':saveStatus}
      </div>
      <label>课程名称<input class="text-field" name="title" value="${esc(plan.title)}" maxlength="100" required></label>
      <section class="course-canvas" aria-label="课程编排工作区">
      <nav class="course-step-tabs" aria-label="课程模块">
        ${plan.modules.map(module=>`<button type="button" data-open-module="${esc(module.id)}"
          aria-pressed="${module.id===activeModule}">${esc(module.title||'未命名模块')}</button>`).join('')}
        <button type="button" data-add-module ${plan.modules.length>=8?'disabled':''}>＋ 添加模块</button>
      </nav>
      ${currentModule?`<div class="course-module-tools">
        <label>模块名称<input class="text-field" name="moduleTitle" maxlength="100" value="${esc(currentModule.title)}"></label>
        <div class="actions">
          <button type="button" data-module-shift="-1" ${activeModuleIndex===0?'disabled':''}>模块前移</button>
          <button type="button" data-module-shift="1" ${activeModuleIndex===plan.modules.length-1?'disabled':''}>模块后移</button>
          <button type="button" data-save-module ${!indices.length?'disabled':''}>模块存入素材库</button>
          <button type="button" data-remove-module ${indices.length?'disabled':''}>移除空模块</button>
        </div></div>`:''}
      ${currentModule?moduleComposer:''}
      <nav class="course-question-list" aria-label="模块题目">${indices.map(index=>`<div data-drop-step="${index}" class="course-step-tab">
        <button class="course-grip" type="button" draggable="true" data-drag-step="${index}" aria-label="拖动题目">↕</button>
        <button type="button" data-open-step="${index}"><span>${esc(plan.steps[index].title||kindNames[plan.steps[index].kind])}</span><span aria-hidden="true">打开 →</span></button>
        </div>`).join('')}${indices.length?`<span class="course-tab-drop-end" data-drop-step="${end}">末尾</span>`:''}
        <button type="button" data-add draggable="true" ${!currentModule||indices.length>=8?'disabled':''}>＋ 添加题目</button>
      </nav>
      <details class="course-material-library"><summary>从素材库组装（${materials.length}）</summary>
        ${reusable.length?`<ul class="course-steps">${reusable.map(item=>`<li><strong>${esc(item.title)}</strong>
          <span>${item.kind==='module'?'模块 · '+item.count+' 题':'题目'}</span>
          <button type="button" data-insert-material="${esc(item.id)}">${item.kind==='module'?'加入课程':'加入当前模块'}</button>
        </li>`).join('')}</ul>`:'<p>可先编写题目，再把题目或整个模块存入素材库。</p>'}</details>
      <details class="course-outline-tools"><summary>更多备课工具</summary><div class="actions">
        <button type="button" data-edit-question>打开预测题编辑器</button>
        <button type="button" data-prep ${currentModule?'':'disabled'}>AI 起草一组题</button></div></details>
      </section></div>
      <ol class="course-steps course-canvas-track" ${editingStep?'':'hidden'}>${plan.steps.map((step,index)=>`<li id="course-step-${index}" data-course-step="${index}" ${index!==activeStep?'hidden':''}>
        <section id="card-ai-${index}" class="course-card-ai" popover data-card-ai="${index}" aria-labelledby="card-ai-title-${index}">
          <div class="course-card-ai-header"><h3 id="card-ai-title-${index}">AI 起草</h3>
            <button type="button" popovertarget="card-ai-${index}" popovertargetaction="hide" aria-label="关闭 AI 浮层">关闭</button></div>
          <label>编程语言（选填）<input class="text-field" name="language${index}" maxlength="40"
            value="${esc(plan.runtimeScope==='rust'?'Rust':step.language||(step.kind==='code'?'Rust':''))}" placeholder="例如 Rust" ${plan.runtimeScope==='rust'?'readonly':''}></label>
          <label>本次要求（选填）<textarea class="text-field" data-ai-brief maxlength="1200" rows="2" placeholder="知识点、学员基础或要观察的错误"></textarea></label>
          ${index?`<label>引用前面的卡片（选填）<select class="text-field" data-ai-reference>
            <option value="">无</option>${plan.steps.slice(0,index).map((prior,i)=>option(i,prior.title)).join('')}</select></label>`:''}
          <button type="button" data-ai-generate>生成预览</button>
          <div data-ai-preview aria-live="polite"></div>
        </section>
        <details ${!step.text||step.kind==='manual'?'open':''}><summary>编辑题面和内容</summary>
        ${step.kind==='manual'?'<div class="course-card-workspace"><section class="course-card-guide"><h3>Guide · 题目与讲解</h3>':''}
        ${aiField(index,'title','步骤名称',`<input id="field-title-${index}" class="text-field" name="title${index}" value="${esc(step.title)}" maxlength="100" required>`)}
        ${aiField(index,'text',step.kind==='manual'?'题面':'给学生的说明',`<textarea id="field-text-${index}" class="text-field" name="text${index}" maxlength="2000" rows="${step.kind==='manual'?5:2}">${esc(step.text)}</textarea>`)}
        ${step.kind==='read'?`<label class="course-checkbox"><input type="checkbox" name="example${index}" ${step.example?'checked':''}>附上本课原始 Rust 示例</label>
        <p class="muted">学生阅读后点「下一步」。发布前请填写说明或附上示例。</p>`:
        step.kind==='predict'?`${aiField(index,'prediction','完整预测题',`<select id="field-prediction-${index}" class="text-field" name="questionId">
          <option value="">Rust 首课模板题</option>${model.questions.map(item=>option(item.id,item.fields.title)).join('')}</select>`)}
          <details><summary>查看题目和答案</summary><p>${esc(question?.prompt||catalog.question)}</p>
          <p>标准答案为 <strong>${esc(predictionAnswer?.label)}</strong>。</p></details>`:
        step.kind==='manual'?`${aiField(index,'criteria','验收项（每行一项）',`<textarea id="field-criteria-${index}" class="text-field" name="criteria${index}" maxlength="2000" rows="3">${esc(step.criteria)}</textarea>`)}
        ${step.casesMode&&plan.runtimeScope==='rust'?`<p>运行语言 · Rust</p>
          <input type="hidden" name="runtime${index}" value="rust">`:
          step.casesMode&&Object.keys(model.runtimes||{}).length?`<label>运行语言<select class="text-field" name="runtime${index}">
            <option value="">请选择语言</option>${Object.entries(model.runtimes).map(([id,{label}])=>
              `<option value="${id}" ${(step.casesMode==='rust-files'?'rust':step.runtime)===id?'selected':''}>${esc(label)}</option>`).join('')}
          </select></label>`:!step.casesMode&&Object.keys(model.runtimes||{}).length?
          `<button type="button" data-enable-online="${index}">改用在线运行</button>`:''}
        <p class="muted">学员提交作品后，教师可以标记未通过的验收项。</p>`:codeFields(step,index)}
        ${['manual','code'].includes(step.kind)&&step.role!=='transfer'&&step.origin?.role!=='transfer'?`${aiField(index,'knowledge','知识点讲解',`<textarea id="field-knowledge-${index}" class="text-field" name="knowledge${index}" maxlength="2000" rows="3">${esc(step.knowledge)}</textarea>`)}
          ${aiField(index,'codeExample',step.activity==='debug'?'待修复代码':'代码示例',`<textarea id="field-codeExample-${index}" class="text-field" name="codeExample${index}" maxlength="4000" rows="4" spellcheck="false">${esc(step.codeExample)}</textarea>`)}`:''}
        ${step.kind==='manual'?`</section><section class="course-author-files" data-author-files="${index}">
          ${courseFileTree(step.casesMode==='rust-files'?'main.rs':model.runtimes?.[step.runtime]?.filename||'起始代码',step.casesMode==='rust-files')}
          <div class="course-author-source"><div data-file-source>
          ${programSourceEditor('taskStarter'+index,'起始代码',step.starter||'',`name="taskStarter${index}" maxlength="12000"`,12)}
          </div>${courseFileViewer()}</div></section></div>
        <details class="course-case-editor"><summary>验收 · 测试用例与试跑</summary>
          ${step.casesMode&&model.rustFiles?`<div data-file-check-choice ${step.casesMode==='rust-files'||step.runtime==='rust'?'':'hidden'}>
            <label>检查内容<select class="text-field" name="casesMode${index}" ${step.casesMode==='rust-files'||step.runtime==='rust'?'':'disabled'}>
              <option value="program">终端输出</option>
              <option value="rust-files" ${step.casesMode==='rust-files'?'selected':''}>生成的文件</option>
            </select></label>
            <p class="muted">文件验收固定读取 input.txt 并检查 output.txt。</p>
          </div>`:''}
          <div data-case-list="${index}"></div>
          <textarea hidden name="cases${index}">${esc(typeof step.cases==='string'?step.cases:step.cases?.length?JSON.stringify(step.cases):'')}</textarea>
                    <p class="muted">教师可查看逐项结果和学生作品，再确认验收。</p>

          <details class="course-reference"><summary>参考实现与常见错误</summary>
          ${['reference','incorrect'].map((type,i)=>`<section class="course-rust-workbench">
            <div>${programSourceEditor('trial-'+type+'-'+index,i?'常见错误实现':'参考实现',step[type]||'',
              `data-case-${type} maxlength="16000" name="${type}${index}"`,10)}</div>
            <section><h3>运行结果</h3><div data-trial-results="${type}"></div></section>
          </section>`).join('')}
          <button type="button" data-case-trial="${index}">试验核对逻辑</button>
          <p data-case-result role="status"></p></details></details>`:''}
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
        <div class="actions"><button type="button" data-shift="-1" data-index="${index}" ${index===indices[0]?'disabled':''}>上移</button>
        <button type="button" data-shift="1" data-index="${index}" ${index===indices.at(-1)?'disabled':''}>下移</button>
        ${plan.modules.length>1?`<label>移动到模块<select data-move-step="${index}"><option value="">选择模块</option>
          ${plan.modules.filter(module=>module.id!==step.moduleId&&moduleSteps(module.id).length<8).map(module=>option(module.id,module.title||'未命名模块')).join('')}</select></label>`:''}
        <button type="button" data-save-material="${index}">题目存入素材库</button>
        <button type="button" data-remove="${index}">移除题目</button></div></li>`).join('')}</ol>
    </fieldset></form></section>
    <div class="course-management" ${editingStep?'hidden':''}>
    <section class="panel below-body"><h2>已发布课程</h2>
      ${published.length?`<ul class="course-steps">${published.map(item=>`<li>
        <h3>${esc(item.title)} <span class="muted">第 ${item.number} 版 · ${item.moduleCount} 模块</span></h3>
        <div class="actions">
          <button type="button" data-version-action="edit-version" data-version="${item.number}">编辑</button>
          <button type="button" data-version-action="archive-version" data-version="${item.number}">归档</button>
          <button type="button" data-version-action="delete-version" data-version="${item.number}">删除</button>
        </div>
</li>`).join('')}</ul>`:'<p>目前没有可分配的课程。</p>'}
      ${[[archived,'已归档'],[deleted,'已删除']].map(([items,label])=>items.length?`<details>
        <summary>${label}（${items.length}）</summary>${items.map(item=>`<div class="actions">
          <span>${esc(item.title)} · 第 ${item.number} 版</span>
          <button type="button" data-version-action="restore-version" data-version="${item.number}">${item.status==='deleted'?'恢复到归档':'取消归档'}</button>
          ${item.status==='deleted'?`<button type="button" class="course-purge-button" data-version-action="purge-version" data-version="${item.number}">彻底删除</button>`:''}
          ${item.status==='archived'?`<button type="button" data-version-action="edit-version" data-version="${item.number}">编辑</button>
            <button type="button" data-version-action="delete-version" data-version="${item.number}">删除</button>`:''}
        </div>`).join('')}</details>`:'').join('')}</section>
    ${model.reviews?.length?`<section class="panel below-body"><h2>待验收的作品</h2>${model.reviews.map((item,index)=>`
      <form class="course-fieldset" data-review="${index}">
        <h3>${esc(item.title)} · ${esc(item.studentName||learners.find(student=>student.id===item.student)?.name||'学员')}</h3>
        <p class="course-note">验收规则：${esc(item.criteria)}</p>${item.checks?.length?`<p>文本输出核对：${item.checks.map(check=>esc(check.name)+' '+esc(check.reason||(check.passed?'匹配':'不匹配'))).join('；')}</p>`: ''}<pre class="pi-log">${esc(item.response)}</pre>
        ${item.items?.length?`<fieldset><legend>标记未通过的验收项</legend>${item.items.map((rule,index)=>
          `<label class="course-checkbox"><input type="checkbox" name="failed" value="${index}">${esc(rule)}${rule===item.trigger?'（触发补练）':''}</label>`).join('')}</fieldset>`:''}
        <label>反馈<textarea class="text-field" name="feedback" maxlength="1000" rows="2"></textarea></label>
        <div class="actions"><button type="submit" value="passed">通过</button>
        <button type="submit" value="revise">退回修改</button></div>
      </form>`).join('')}</section>`:''}
    <section class="panel below-body"><h2>学员进度</h2>${progress.length?progress.map(item=>`<p>
      <strong>${esc(item.studentName||learners.find(student=>student.id===item.student)?.name||'学员')}</strong> · ${esc(item.title)} · 第 ${item.version} 版 ·
      ${item.done}/${item.total} 步 ${item.next?'· '+esc(item.next):'· 已完成'}</p>`).join(''):'<p>学生认领课程后，可在这里查看进度。</p>'}</section></div>`;
    const form=content.querySelector('[data-course-draft]');
    form.querySelectorAll('[data-open-step]').forEach(button=>{
      button.onclick=()=>{
        readForm();
        activeStep=Number(button.dataset.openStep);
        editingStep=true;
        draw();
        content.querySelector('[data-question-heading]').focus();
      };
    });
    const lessonInput=form.querySelector('[data-lesson-intent]');
    const lessonPreview=form.querySelector('[data-lesson-preview]');
    form.addEventListener('input',event=>{
      if(!event.target.name)return;
      if(event.target.name==='moduleTitle'){
        const selected=form.querySelector('[data-open-module][aria-pressed="true"]');
        if(selected)selected.textContent=event.target.value||'未命名模块';
      }
      const titleIndex=/^title(\d+)$/.exec(event.target.name||'')?.[1];
      if(titleIndex!==undefined) {
        const tab=form.querySelector('[data-open-step="'+titleIndex+'"]');
        if(tab)tab.firstElementChild.textContent=event.target.value||kindNames[plan.steps[titleIndex].kind];
        const heading=form.querySelector('[data-question-heading]');
        if(editingStep&&Number(titleIndex)===activeStep)heading.textContent=event.target.value||'未命名题目';
      }
      readForm();
      saveDraft();
    });
    form.querySelectorAll('[data-move-step]').forEach(picker=>{
      picker.onchange=()=>{
        if(!picker.value)return;
        readForm();
        const moved=plan.steps[Number(picker.dataset.moveStep)];
        moved.moduleId=picker.value;
        activeModule=picker.value;
        orderSteps(moved);
        saveDraft(true);
        draw();
      };
    });
    form.addEventListener('change',event=>{
      if(!event.target.name)return;
      readForm();
      saveDraft(true);
    });
    const generate=form.querySelector('[data-lesson-generate]');
    if(generate)generate.onclick=()=>{
      const lessonIntent=lessonInput.value.trim();
      if(!lessonIntent){status('请先写一段教学意图。');lessonInput.focus();return;}
      lessonPreview.replaceChildren();
      perform(async()=>{
        const draft=await request('draft-lesson',{intent:lessonIntent});
        lessonPreview.innerHTML=`<h3>${esc(draft.plan.title)}</h3><p class="course-note">${esc(draft.reason)}</p>
          ${draft.review.length?`<h4>请教师确认</h4><ul>${draft.review.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:''}
          <ol>${draft.plan.steps.map(step=>`<li><details open><summary>${esc(step.title)}</summary>
            <p class="course-note">${esc(step.text)}</p>
            ${step.knowledge?`<p class="course-note">${esc(step.knowledge)}</p>`:''}
            ${[['起始代码',step.starter],['参考实现',step.reference],['常见错误',step.incorrect],['代码示例',step.codeExample]]
              .filter(([,source])=>source).map(([label,source])=>`<details><summary>${label}</summary><pre class="pi-log">${esc(source)}</pre></details>`).join('')}
            ${step.criteria?`<p class="course-note">验收项\n${esc(step.criteria)}</p>`:''}
            ${step.cases?.length?`<details><summary>验证用例（${step.cases.length}）</summary>${step.cases.map(item=>
              `<p class="course-note">${esc(item.name)}\n输入\n${esc(item.input)}\n预期输出\n${esc(item.expected)}</p>`).join('')}</details>`:''}
          </details></li>`).join('')}</ol>
          <div class="actions"><button type="button" data-lesson-use>采用到当前模块</button>
          <button type="button" data-lesson-discard>丢弃预览</button></div>`;
        lessonPreview.querySelector('[data-lesson-discard]').onclick=()=>lessonPreview.replaceChildren();
        lessonPreview.querySelector('[data-lesson-use]').onclick=()=>{
          if(indices.length&&!window.confirm('采用这份草稿会替换当前模块的题目。继续？'))return;
          readForm();
          if(!activeModule){
            activeModule=crypto.randomUUID();
            plan.modules.push({id:activeModule,title:draft.plan.title});
          }
          if(!plan.title)plan.title=draft.plan.title;
          plan.steps=plan.steps.filter(step=>step.moduleId!==activeModule);
          const drafted=draft.plan.steps.map(step=>defaultExecution({...step,moduleId:activeModule},plan.runtimeScope||draft.plan.runtimeScope));
          plan.steps.push(...drafted);
          orderSteps(drafted[0]);
          saveDraft(true);
          draw();
          content.querySelector('[data-open-step]')?.focus();
          status('已填入当前模块。请核对题面、代码和验收。');
        };
        status('模块草稿已生成，请核对后采用。');
      },'正在整理教学意图并起草课程…');
    };
    plan.steps.forEach((step,index)=>{
      const picker=form.elements.namedItem('runtime'+index);
      if(!picker||picker.type==='hidden')return;
      picker.onchange=()=>{
        // Restore the language's default check without moving focus or redrawing the card.
        const check=form.elements.namedItem('casesMode'+index);
        if(check){
          const files=picker.value==='rust';
          check.disabled=!files;
          check.closest('[data-file-check-choice]').hidden=!files;
          if(!files)check.value='program';
        }
        const language=form.elements.namedItem('language'+index);
        if(language)language.value=model.runtimes[picker.value]?.label||'';
      };
    });
    form.querySelectorAll('[data-case-list]').forEach(list=>bindCourseCases(list,form));
    const authorFiles=new Map();
    form.querySelectorAll('[data-author-files]').forEach(workspace=>{
      const index=workspace.dataset.authorFiles;
      const backing=form.elements.namedItem('cases'+index);
      const mode=form.elements.namedItem('casesMode'+index);
      const editor=workspace.closest('[data-course-step]').querySelector('.course-case-editor');
      const update=bindCourseFileNavigation(workspace);
      const drawFiles=checks=>{
        let cases=[];
        try {
          const value=JSON.parse(backing.value||'[]');
          if(Array.isArray(value))cases=value;
        }catch {}
        const casesMode=mode?.value??plan.steps[index].casesMode;
        update({cases,casesMode,fileDraft:{checks}},true);
      };
      authorFiles.set(index,drawFiles);
      backing.addEventListener('input',()=>drawFiles());
      backing.addEventListener('change',()=>drawFiles());
      mode?.addEventListener('change',()=>drawFiles());
      form.elements.namedItem('runtime'+index)?.addEventListener('change',()=>drawFiles());
      editor.querySelector('[data-case-reference]').addEventListener('input',()=>drawFiles());
      drawFiles();
    });
    form.querySelectorAll('textarea[data-case-reference],textarea[data-case-incorrect],textarea[data-trial-code],textarea[name^="starter"],textarea[name^="taskStarter"],textarea[name^="codeExample"]')
      .forEach(bindCodeEditor);
    form.querySelectorAll('[data-case-trial]').forEach(button=>{
      button.onclick=()=>{
        const editor=button.closest('.course-case-editor');
        const result=editor.querySelector('[data-case-result]');
        const index=button.dataset.caseTrial;
        const mode=form.elements.namedItem('casesMode'+index)?.value??plan.steps[index].casesMode;
        const runtime=form.elements.namedItem('runtime'+index)?.value;
        const online=['rust-files','program'].includes(mode);
        let reference=editor.querySelector('[data-case-reference]').value;
        let incorrect=editor.querySelector('[data-case-incorrect]').value;
        const rawCases=form.elements.namedItem('cases'+index).value;
        let cases;
        try{
          cases=JSON.parse(rawCases||'[]');
          if(!online){reference=JSON.parse(reference);incorrect=JSON.parse(incorrect);}
        }catch {result.textContent='请检查用例格式。文本核对模式下，两组实际输出也须是 JSON 字符串数组。';return;}
        const action=mode==='rust-files'?'trial-rust-files':mode==='program'?'trial-program':'trial-cases';
        perform(async()=>{
          const run=await request(action,{cases,runtime,reference,incorrect});
          authorFiles.get(index)?.(run.reference);
          const assignment={cases,casesMode:mode};
          for(const type of ['reference','incorrect']){
            editor.querySelector('[data-trial-results="'+type+'"]').innerHTML=rustFileResults({...assignment,fileDraft:{checks:run[type]}});
          }
          result.textContent=run.verified?'参考实现全部通过，且至少一项用例识别了常见错误。':'请核对参考实现或补上能识别常见错误的用例。';
          status('');
        },'正在核对验证用例…');
      };
    });
    content.querySelectorAll('[data-version-action]').forEach(button=>{
      button.onclick=()=>{
        const action=button.dataset.versionAction;
        const version=Number(button.dataset.version);
        if(action==='edit-version'&&!window.confirm('载入这个版本会替换当前编辑区内容。请先保存需要保留的草稿。继续编辑？'))return;
        if(action==='delete-version'&&!window.confirm('删除后将停止认领，已开始学习的学员可以继续。课程可以从「已删除」恢复。确定删除？'))return;
        if(action==='purge-version'){
          const title=model.versions.find(item=>item.number===version)?.title||'此课程';
          if(!window.confirm(`彻底删除「${title}」第 ${version} 版？这会永久移除该版本及其在学习路线中的引用。已开始学习的学员仍可继续。`))return;
        }
        readForm();
        perform(async()=>{
          const response=await request(action,{version});
          if(action==='edit-version'){
            await flushDraft();
            plan=withModules(response.plan);
            draw();
            content.querySelector('[data-course-draft] [name="title"]')?.focus();
            status('已载入第 '+version+' 版。修改后可发布新版本。');
            return;
          }
          model=response;
          draw();
          status({'archive-version':'课程已归档。','delete-version':'课程已移到「已删除」。','restore-version':'课程已恢复。','purge-version':'课程版本已彻底删除。'}[action]);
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
    function addStep(index) {
      if(!activeModule||moduleSteps(activeModule).length>=8)return;
      plan.steps.splice(index,0,defaultExecution({kind:'manual',moduleId:activeModule,title:'新题目',text:''}));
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
                saveDraft(true);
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
      drag=button.hasAttribute('data-add')?{add:true}:{index:Number(button.dataset.dragStep)};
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
      if(drag.add){addStep(index);activeStep=index;}
      else {
        const [step]=plan.steps.splice(drag.index,1);
        activeStep=index-(drag.index<index?1:0);
        plan.steps.splice(activeStep,0,step);
      }
      drag=undefined;
      saveDraft(true);
      draw();
    };
    form.onclick=event=>{
      const button=event.target.closest('button');
      if(!button||button.hasAttribute('data-open-step')||button.type==='submit'||button.closest('[data-course-files],[data-card-ai],.course-lesson-draft,.course-case-editor')||button.hasAttribute('popovertarget'))return;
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
      if(button.hasAttribute('data-draft-undo')){
        perform(async()=>{
          await flushDraft();
          if(draftSaveError)throw new Error('当前修改尚未保存，请重试保存后再撤销。');
          model=await request('undo-draft');
          plan=withModules(model.plan);
          undoCount=model.draftUndoCount||0;
          draftStatus('已撤销上一步，草稿已保存');
          draw();
          content.querySelector('[data-draft-undo]:not(:disabled)')?.focus();
          status('');
        },'正在恢复上一步…');
        return;
      }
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
      if(button.hasAttribute('data-back-outline')){
        editingStep=false;
        draw();
        content.querySelector('[data-open-step="'+activeStep+'"]')?.focus();
        return;
      }
      if(button.hasAttribute('data-preview')){editing=false;preview=Math.max(0,activeStep);previewRemediation=false;}
      if(button.hasAttribute('data-save-material')||button.hasAttribute('data-save-module')){
        const isModule=button.hasAttribute('data-save-module');
        const selected=isModule?indices.map(index=>plan.steps[index]):[plan.steps[Number(button.dataset.saveMaterial)]];
        const title=isModule?currentModule.title:selected[0]?.title;
        perform(async()=>{
          await flushDraft();
          model=await request('save-material',{kind:isModule?'module':'question',title,steps:selected,
            questionId:selected.some(step=>step.kind==='predict')?plan.questionId:undefined});
          draw();status('已存入素材库，可以在其他课程中使用。');
        },'正在保存素材…');
        return;
      }
      if(button.dataset.insertMaterial){
        perform(async()=>{
          const item=await request('open-material',{id:button.dataset.insertMaterial});
          if(item.steps.some(step=>step.kind==='predict')&&plan.steps.some(step=>step.kind==='predict'))
            throw new Error('课程已有预测题，请先调整再加入。');
          if(item.kind==='module'&&plan.modules.length>=8||
             item.kind==='question'&&(!currentModule||indices.length>=8))
            throw new Error('当前课程或模块已达容量上限。');
          if(item.kind==='module'){
            activeModule=crypto.randomUUID();
            plan.modules.push({id:activeModule,title:item.title});
          }
          if(item.questionId)plan.questionId=item.questionId;
          const inserted=item.steps.map(step=>({...step,moduleId:activeModule}));
          plan.steps.push(...inserted);
          orderSteps(inserted[0]);
          await saveDraft(true);
          if(draftSaveError)throw draftSaveError;
          draw();status('已加入，可以继续修改。');
        },'正在加入素材…');
        return;
      }
      if(button.hasAttribute('data-new-course')){
        if((plan.steps.length||plan.title)&&!confirm('开始新课程？当前草稿可用「撤销上一步」恢复。'))return;
        const id=crypto.randomUUID();
        plan={title:'',modules:[{id,title:'模块 1'}],steps:[]};
        selectModule(id);
        saveDraft(true);draw();return;
      }
      if(button.hasAttribute('data-open-routes')){
        editingRoutes=true;draw();return;
      }
      if(button.hasAttribute('data-open-module')){selectModule(button.dataset.openModule);draw();return;}
      if(button.hasAttribute('data-add-module')){
        const id=crypto.randomUUID();
        plan.modules.push({id,title:'模块 '+(plan.modules.length+1)});
        selectModule(id);
      }
      if(button.hasAttribute('data-remove-module')&&!indices.length){
        plan.modules.splice(activeModuleIndex,1);
        selectModule(plan.modules[Math.max(0,activeModuleIndex-1)]?.id);
      }
      if(button.dataset.moduleShift){
        const selected=plan.steps[activeStep],target=activeModuleIndex+Number(button.dataset.moduleShift);
        if(plan.modules[target]){
          [plan.modules[activeModuleIndex],plan.modules[target]]=[plan.modules[target],plan.modules[activeModuleIndex]];
          orderSteps(selected);
        }
      }
      if(button.hasAttribute('data-add')){activeStep=end;addStep(activeStep);editingStep=true;}
      if(button.hasAttribute('data-enable-online')){
        const index=Number(button.dataset.enableOnline);
        plan.steps[index]=defaultExecution(plan.steps[index]);
      }
      if(button.hasAttribute('data-add-branch')){
        const step=plan.steps[Number(button.dataset.addBranch)];
        step.remediation={title:'补练',text:'',criteria:'',trigger:(step.criteria||'').split('\n').map(line=>line.trim()).filter(Boolean)[0]||''};
      }
      if(button.hasAttribute('data-remove-branch'))delete plan.steps[Number(button.dataset.removeBranch)].remediation;
      if(button.hasAttribute('data-remove')){plan.steps.splice(Number(button.dataset.remove),1);editingStep=false;}
      if(button.dataset.shift){
        const index=Number(button.dataset.index),target=index+Number(button.dataset.shift);
        [plan.steps[index],plan.steps[target]]=[plan.steps[target],plan.steps[index]];
        activeStep=target;
      }
      if(button.matches('[data-add],[data-add-module],[data-remove-module],[data-module-shift],[data-enable-online],[data-add-branch],[data-remove-branch],[data-remove],[data-shift]'))saveDraft(true);
      draw();
    };
    form.onsubmit=event=>{
      event.preventDefault();
      readForm();
      if(event.submitter?.value!=='publish'){saveDraft(true);return;}
      perform(async()=>{
        await flushDraft();
        model=await request('publish',{plan});
        undoCount=model.draftUndoCount||0;
        plan=withModules(model.plan);
        draftStatus('草稿已保存');
        draw();
        status('课程已发布，学生现在可以认领。');
      },'正在发布…');
    };
  }
  window.addEventListener('pagehide',()=>{if(content.isConnected)flushDraft();},{once:true});
  draw();
}

const defaultRustSource='fn main() {\n    \n}';
function programSourceEditor(id,label,source,attributes,rows=18) {
  return `<label for="${id}">${esc(label)}</label>
    <textarea id="${id}" class="text-field" rows="${rows}" spellcheck="false" ${attributes}>${esc(source)}</textarea>`;
}

function courseFileTree(filename,files) {
  return `<nav class="course-file-tree" data-course-files aria-label="项目文件">
    <strong>项目文件</strong>
    <button type="button" class="course-file-button" data-open-file="source" aria-pressed="true">${esc(filename)}</button>
    <button type="button" class="course-file-button" data-open-file="input" aria-pressed="false" ${files?'':'hidden'}>input.txt</button>
    <button type="button" class="course-file-button" data-open-file="output" aria-pressed="false" ${files?'':'hidden'}>output.txt</button>
  </nav>`;
}

function courseFileViewer() {
  return `<section class="course-file-viewer" data-file-viewer hidden>
    <header><strong data-file-name></strong><label>用例<select class="text-field" data-file-case></select></label></header>
    <p data-file-note role="status"></p><pre class="pi-log" data-file-text></pre>
    <details data-file-expected hidden><summary>预期输出</summary><pre class="pi-log"></pre></details>
  </section>`;
}

function bindCourseFileNavigation(workspace) {
  const tree=workspace.querySelector('[data-course-files]');
  if(!tree)return ()=>{};
  const source=workspace.querySelector('[data-file-source]');
  const viewer=workspace.querySelector('[data-file-viewer]');
  const select=viewer.querySelector('[data-file-case]');
  const note=viewer.querySelector('[data-file-note]');
  const text=viewer.querySelector('[data-file-text]');
  const expected=viewer.querySelector('[data-file-expected]');
  let file='source',index=0,cases=[],checks,teacher=false;

  function draw() {
    source.hidden=file!=='source';
    viewer.hidden=file==='source';
    if(viewer.hidden)return;
    const item=cases[index];
    const value=file==='input'?item?.input:checks?.[index]?.actual;
    viewer.querySelector('[data-file-name]').textContent=file==='input'?'input.txt':'output.txt';
    text.hidden=value===undefined;
    text.textContent=value??'';
    note.textContent=!item?'暂无用例。':value===''?'空文件。':value!==undefined?'':
      checks?.[index]?.reason|| (teacher?'运行参考实现后显示实际输出。':'编译运行后显示实际输出。');
    expected.hidden=!(teacher&&file==='output'&&typeof item?.expected==='string');
    expected.querySelector('pre').textContent=item?.expected??'';
  }

  function show(next) {
    file=next;
    tree.querySelectorAll('[data-open-file]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.openFile===file));
    });
    draw();
  }
  tree.onclick=event=>{
    const button=event.target.closest('[data-open-file]');
    if(!button||button.hidden)return;
    show(button.dataset.openFile);
  };
  source.addEventListener('invalid',()=>show('source'),true);
  select.onchange=()=>{
    index=Number(select.value);
    draw();
  };
  return (state,author=false)=>{
    ({cases}=state);
    checks=state.submission?.status==='pending'?state.submission.checks:state.fileDraft?.checks;
    teacher=author;
    index=Math.min(index,Math.max(0,cases.length-1));
    select.replaceChildren(...cases.map((item,number)=>new Option(item?.name||'用例 '+(number+1),number)));
    select.value=index;
    select.disabled=cases.length===0;
    const files=state.casesMode==='rust-files';
    tree.querySelectorAll('[data-open-file]:not([data-open-file="source"])').forEach(button=>{button.hidden=!files;});
    show(files?file:'source');
  };
}

function rustFileWorkbench(assignment,source,pending,actions) {
  return `<div class="course-rust-workbench ${assignment.casesMode==='rust-files'?'course-workspace-with-files':''}">
    ${assignment.casesMode==='rust-files'?courseFileTree('main.rs',true):''}
    <div class="course-workbench-editor">
      ${assignment.coachAvailable?`<button type="button" class="course-editor-coach" popovertarget="course-editor-coach">✦ AI 提示</button>
        <section id="course-editor-coach" class="course-card-ai" popover aria-labelledby="course-editor-coach-title">
          <div class="course-card-ai-header"><h3 id="course-editor-coach-title">编程助手</h3>
            <button type="button" popovertarget="course-editor-coach" popovertargetaction="hide">关闭</button></div>
          <p class="muted">请求提示会发送当前题面、代码和匹配的最近失败结果。</p>
          <div class="actions"><button type="button" data-coach-plan>拆解任务</button>
            <button type="button" data-coach-scaffold>查看代码骨架</button></div>
          <ol data-coach-steps aria-live="polite"></ol>
          <div data-coach-scaffold-result aria-live="polite"></div>
        </section>`:''}
      <div data-file-source>${programSourceEditor('course-rust-source',assignment.runtime?.filename||'main.rs',source,
      `name="response" maxlength="12000" required ${pending?'readonly':''}`)}</div>
      ${assignment.casesMode==='rust-files'?courseFileViewer():''}
      ${actions?`<div class="actions">${actions}</div>`:''}</div>
    <section class="course-workbench-results"><h3>输入、输出与验收</h3>
      <div data-file-results aria-live="polite">${rustFileResults(assignment,true)}</div></section>
  </div>`;
}

function rustFileResults(assignment,workbench=false) {
  const checks=assignment.submission?.status==='pending'?assignment.submission.checks:assignment.fileDraft?.checks;
  return assignment.cases.map((item,index)=>{
    const check=checks?.[index];
    return `<details ${workbench&&(index===0||check&&!check.passed)?'open':check&&!check.passed?'open':''}><summary>${esc(item.name)}${check?
      ` <span class="course-run-state ${check.passed?'is-passed':'is-failed'}">${esc(check.reason)}</span>`:''}</summary>
      <p tabindex="-1" data-run-input>${assignment.casesMode==='program'?'标准输入':'输入 · input.txt'}</p><pre class="pi-log">${esc(item.input)}</pre>
      ${workbench||check?.actual!==undefined?`<p tabindex="-1" data-run-output>${assignment.casesMode==='program'?'实际标准输出':'实际输出 · output.txt'}</p>
        ${check?.actual!==undefined?`<pre class="pi-log">${esc(check.actual)}</pre>`:
          `<p class="muted">${check?'这次运行没有可显示的输出。':'编译运行后显示。'}</p>`}`:''}
      ${check?.diagnostic?`<p>编译诊断</p><pre class="pi-log">${esc(check.diagnostic)}</pre>`:''}</details>`;
  }).join('');
}

function bindCourseCatalog(panel,courses,open,claim) {
  const teachers=new Map(courses.map(({teacher})=>[teacher.id,teacher.name]));
  const routes=new Map(courses.flatMap(course=>course.routes.map(route=>[route.id,route.title])));
  if(courses.some(course=>!course.routes.length))routes.set('standalone','独立课程');
  const select=(name,label,items)=>`<label>${label}<select name="${name}" class="text-field">
    <option value="">全部</option>${[...items].sort((a,b)=>a[1].localeCompare(b[1],'zh')).map(([id,title])=>option(id,title)).join('')}</select></label>`;
  panel.innerHTML=`<h2>课程目录</h2>${courses.length?`<fieldset class="course-fieldset">
    <div class="course-catalog-filters">
      ${select('teacher','教师',teachers)}
      ${select('route','路线',routes)}
      <label>课程<input class="text-field" type="search" name="course" placeholder="按课程名搜索"></label>
      <label>题目<input class="text-field" type="search" name="question" placeholder="按题目名搜索"></label>
    </div><p data-catalog-count role="status"></p><ul class="course-steps" data-catalog-results></ul>
    </fieldset>`:'<p>目前没有已发布的课程。</p>'}`;
  if(!courses.length)return;
  const results=panel.querySelector('[data-catalog-results]');
  const count=panel.querySelector('[data-catalog-count]');
  const value=name=>panel.querySelector('[name="'+name+'"]').value.trim();
  const match=(title,query)=>title.toLowerCase().includes(query.toLowerCase());
  const byId=new Map(courses.map(course=>[course.id,course]));
  function draw() {
    const teacher=value('teacher'),route=value('route'),courseQuery=value('course'),question=value('question');
    const filtered=courses.filter(course=>(!teacher||course.teacher.id===teacher)&&
      (!route||(route==='standalone'?!course.routes.length:course.routes.some(item=>item.id===route)))&&match(course.title,courseQuery)&&
      (!question||course.questions.some(title=>match(title,question))));
    count.textContent=filtered.length?`找到 ${filtered.length} 门课程`:'没有符合筛选条件的课程。';
    results.innerHTML=filtered.map(course=>`<li><strong>${esc(course.title)}</strong>
      <p class="muted">${esc(course.teacher.name)} · 第 ${course.version} 版 · ${course.questions.length} 题
      ${course.routes.length?' · '+esc(course.routes.map(item=>item.title).join('、')):''}</p>
      ${question?`<p>匹配题目 · ${esc(course.questions.filter(title=>match(title,question)).join('、'))}</p>`:''}
      <button type="button" class="${course.assignmentId?'':'primary'}" data-catalog-course="${esc(course.id)}">
        ${course.assignmentId?'继续学习':'认领课程'}</button></li>`).join('');
  }
  panel.oninput=event=>{if(event.target.name)draw();};
  results.onclick=event=>{
    const item=byId.get(event.target.closest('button')?.dataset.catalogCourse);
    if(item) {
      if(item.assignmentId)open(item.assignmentId);
      else claim(item.id);
    }
  };
  draw();
}

function showStudent(content,model,perform,status) {
  let assignment;
  const open=id=>perform(async()=>{assignment=await request('open',{id});draw(true);status('');},'正在打开课程…');
  const claim=courseId=>perform(async()=>{
    const {id}=await request('claim',{courseId});
    assignment=await request('open',{id});
    draw(true);status('课程已认领。');
  },'正在认领课程…');
  function draw(focus=false) {
    if(!assignment){
      const courseLink=item=>`<p><button type="button" data-open="${esc(item.id)}">${esc(item.title)}</button>
        <span>${item.module?' · '+esc(item.module):''}
        · 第 ${item.version} 版 · ${item.done}/${item.total} 题</span></p>`;
      const routes=model.routes||[];
      const included=new Set(routes.flatMap(route=>route.courses.map(course=>course.id)));
      const standalone=model.assignments.filter(item=>!included.has(item.id));
      content.innerHTML=`<section class="panel below-body">
        ${model.assignments.length?'<a href="#course-catalog">浏览课程目录</a>':''}
        ${routes.map(route=>`<section><h2>${esc(route.title)}</h2>
          <ol class="course-steps">${route.courses.map(course=>`<li>${courseLink(course)}</li>`).join('')}</ol></section>`).join('')}
        ${standalone.length?`<h2>独立课程</h2>${standalone.map(courseLink).join('')}`:''}
        ${!model.assignments.length?'<p>还没有认领课程，可以从下方目录挑选。</p>':''}</section><section class="panel below-body" id="course-catalog" data-course-catalog></section>`;
      content.querySelectorAll('[data-open]').forEach(button=>button.onclick=()=>open(button.dataset.open));
      bindCourseCatalog(content.querySelector('[data-course-catalog]'),model.availableCourses||[],open,claim);
      return;
    }
    const {plan,index,result}=assignment;
    const step=plan.steps[index];
    const rustFiles=assignment.casesMode==='rust-files';
    const running=rustFiles||assignment.casesMode==='program';
    const pending=assignment.submission?.status==='pending';
    content.innerHTML=`<section class="panel below-body"><div class="actions"><a href="/?view=courses">返回我的课程</a>
      <span>${esc(plan.title)}${assignment.module?' · '+esc(assignment.module):''} · 第 ${assignment.version} 版${step?` · ${index+1} / ${plan.steps.length}`:''}</span></div>
      ${assignment.inRemediation?'<p class="muted">当前补练 · 通过后回到原题</p>':''}
      ${step?`<form><fieldset class="course-fieldset">${stepContent(step,model.catalog,assignment.code,assignment.question,assignment.codeBrief,assignment.submission,running)}
        ${running?rustFileWorkbench(assignment,pending?assignment.submission.response:
          assignment.fileDraft?.response??assignment.submission?.response??(assignment.starter|| (step.activity==='debug'&&step.codeExample?step.codeExample:
            assignment.runtime?.starter??defaultRustSource)),pending,
          pending?'<span>等待教师核对</span>':`<button type="submit" class="primary" value="try-rust-files">编译运行</button>
            <button type="submit" value="save-rust-files" formnovalidate>保存代码</button>
            <button type="submit" value="run-rust-files">提交教师验收</button>`):
        assignment.cases?.map((item,i)=>`<label>${esc(item.name)}<span class="course-note">输入\n${esc(item.input)}</span>
          <textarea class="text-field" name="output" maxlength="3000" rows="2" ${pending?'readonly':''}>${esc(assignment.submission?.outputs?.[i])}</textarea>
          ${assignment.submission?.checks?.[i]?`<span>${assignment.submission.checks[i].passed?'输出匹配':'输出不匹配'}</span>`:''}</label>`).join('')||''}
        ${running?'':`<div class="actions"><button type="submit" class="primary" ${pending?'disabled':''}
          value="${step.kind==='code'?'run':step.kind}">${{read:'下一步',predict:'检查预测',code:'验收代码',
          manual:pending?'等待教师核对':'提交教师验收'}[step.kind]}</button>
          ${step.kind==='code'?'<button type="submit" value="save-code">保存代码草稿</button>':''}</div>`}
      </fieldset></form>`:'<h2 tabindex="-1">本课已完成</h2>'}
      ${(!step||step.kind==='code')?codeResultMarkup(result):''}
      </section>`;
    if(focus)content.querySelector('h2')?.focus();
    const form=content.querySelector('form');
    if(!form)return;
    const updateFiles=running?bindCourseFileNavigation(content.querySelector('.course-rust-workbench')):()=>{};
    if(running)updateFiles(assignment);
    if(running&&!pending){
      const editor=form.elements.response;
      const codeEditor=bindCodeEditor(editor);
      const coach=form.querySelector('#course-editor-coach');
      if(coach){
        const ask=(mode,step)=>request('coach-program',{id:assignment.id,revision:assignment.revision,mode,step,code:editor.value});
        const list=coach.querySelector('[data-coach-steps]');
        coach.querySelector('[data-coach-plan]').onclick=()=>perform(async()=>{
          const {steps}=await ask('plan');
          list.replaceChildren(...steps.map(step=>{
            const row=document.createElement('li');
            const button=document.createElement('button');
            const hint=document.createElement('p');
            button.type='button';
            button.textContent=step;
            hint.className='course-note';
            row.append(button,hint);
            button.onclick=()=>perform(async()=>{
              const response=await ask('step',step);
              hint.textContent=response.hint;
              if(response.line){
                const locate=document.createElement('button');
                locate.type='button';
                locate.textContent='查看第 '+response.line+' 行';
                locate.onclick=()=>{coach.hidePopover();codeEditor.locate(response.line);};
                hint.append(' ',locate);
              }
              status('');
            },'正在请求这一步的提示…');
            return row;
          }));
          status('');
        },'正在拆解任务…');
        coach.querySelector('[data-coach-scaffold]').onclick=()=>perform(async()=>{
          const {scaffold}=await ask('scaffold');
          const result=coach.querySelector('[data-coach-scaffold-result]');
          const heading=document.createElement('h4');
          heading.textContent='代码骨架';
          const snippet=document.createElement('pre');
          snippet.className='pi-log';
          snippet.textContent=scaffold;
          result.replaceChildren(heading,snippet);
          status('');
        },'正在生成带 TODO 的代码骨架…');
      }
      editor.addEventListener('input',()=>{
        const results=content.querySelector('[data-file-results]');
        if(assignment.fileDraft?.checks){
          const state={...assignment,fileDraft:undefined};
          results.innerHTML=rustFileResults(state,true);
          updateFiles(state);
        }
      });
    }
    form.onsubmit=event=>{
      event.preventDefault();
      const action=event.submitter?.value;
      if(!action)return;
      const values=new FormData(form);
      const fields=Object.fromEntries(values);
      delete fields.output;
      if(assignment.cases?.length&&!running)fields.outputs=values.getAll('output');
      perform(async()=>{
        assignment=await request(action,{id:assignment.id,revision:assignment.revision,...fields});
        if(['try-rust-files','save-rust-files'].includes(action)){
          content.querySelector('[data-file-results]').innerHTML=rustFileResults(assignment,true);
          updateFiles(assignment);
          status(action==='try-rust-files'?'运行完成。':'代码已保存。');
          return;
        }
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
      },['run','try-rust-files','run-rust-files'].includes(action)?'正在编译并运行代码…':'');
    };
  }
  draw();
}
