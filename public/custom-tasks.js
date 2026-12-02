import {apiFetch} from './account-api.js';
import {escape as esc} from './learning-extras.js';
import {bindCodeEditor} from './code-editor.js';

const empty={title:'',brief:'',starter:'function solve(x) {\n  return x;\n}',reference:'',wrong:'',prompt:'',
  cases:[{input:1,expected:1,example:true},{input:0,expected:0,example:false}]};

async function api(body) {
  const response=await apiFetch('/api/custom-tasks',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error);
  return data;
}

export function bindCustomTasks(teacher) {
  const root=document.querySelector('#learning-extra');
  let model,busy=false,disposed=false,selectedId,editor;
  const drafts=new Map();
  function draw(message='') {
    editor?.dispose();
    if(disposed)return;
    root.innerHTML=`<div class="intro"><div><h1>${teacher?'自编题与共备':'教师自编题'}</h1></div></div>
      <section class="panel below-body club-body"><p role="status" id="custom-status">${esc(message)}</p>
      ${teacher?teacherMarkup():studentMarkup()}</section>`;
    if(teacher)bindTeacher();
    else bindStudent();
  }
  function teacherMarkup() {
    const draft=model.drafts.find(item=>item.id===selectedId);
    const f=draft?.fields||empty;
    return `<label class="field-label">草稿<select class="text-field" id="custom-picker"><option value="">新题</option>
      ${model.drafts.map(item=>`<option value="${item.id}" ${item===draft?'selected':''}>${esc(item.fields.title)}</option>`).join('')}</select></label>
      ${draft?.origin?`<p>复制自 ${esc(draft.origin.title)} 第 ${draft.origin.version} 版</p>`:''}
      <p>首版使用 solve(x)，输入和预期均为整数。至少提供一个公开示例和一个隐藏用例。</p>
      <form id="custom-draft" class="club-fields">
      ${[['title','题名'],['brief','题意'],['starter','学生起始代码'],['reference','参考解'],['wrong','常见错误写法'],['cases','用例 JSON'],['prompt','教师追问建议']].map(([name,label])=>
        `<label class="field-label">${label}<textarea ${name==='prompt'?'':'required'} name="${name}" class="text-field" rows="${name==='title'?1:4}">${esc(name==='cases'?JSON.stringify(f.cases,null,2):f[name])}</textarea></label>`).join('')}
      <button>保存草稿</button></form>
      ${draft?`<div class="actions"><button id="custom-verify">试跑参考解和错误解</button>
        <button id="custom-publish" ${draft.verified?'':'disabled'}>发布已验证版本</button></div>`:''}
      <h2>已发布版本</h2>${model.versions.map(item=>`<div><p>${esc(item.title)} · 第 ${item.version} 版</p>
        <div class="actions"><button data-custom-share="${item.id}" data-shared="${Boolean(item.sharedAt)}">${item.sharedAt?'撤回共备模板':'放入教师共备'}</button>
        <form data-custom-assign="${item.id}"><select aria-label="分配给学员" name="learner" class="text-field">${model.learners.map(learner=>
          `<option value="${esc(learner.id)}">${esc(learner.name)}</option>`).join('')}</select><button ${model.learners.length?'':'disabled'}>发给学员</button></form></div>
        ${model.assignments.filter(a=>a.versionId===item.id).map(a=>`<p>${esc(model.learners.find(l=>l.id===a.learner)?.name)} · ${a.passed?'已通过':'未通过'} · ${a.checks} 次验收</p>`).join('')}</div>`).join('')||'<p>暂无发布版本。</p>'}
      <h2>其他教师的共备模板</h2>${model.templates.map(item=>`<p>${esc(item.title)} · 第 ${item.version} 版
        <button data-custom-copy="${item.id}">复制为我的草稿</button></p>`).join('')||'<p>暂无可复制的模板。</p>'}`;
  }
  function bindTeacher() {
    root.querySelector('#custom-picker').onchange=event=>{selectedId=event.target.value;draw();};
    const form=root.querySelector('#custom-draft');
    form.oninput=()=>{
      for(const id of ['custom-verify','custom-publish']){const item=root.querySelector('#'+id);if(item)item.disabled=true;}
    };
    form.onsubmit=event=>{
      event.preventDefault();
      const fields=Object.fromEntries(new FormData(form));
      mutate(async()=>{
        try{fields.cases=JSON.parse(fields.cases);}catch{throw new Error('用例 JSON 格式无效。');}
        selectedId=(await api({action:'save',id:selectedId,...fields})).id;
        await load('草稿已保存。');
      });
    };
    root.querySelector('#custom-verify')?.addEventListener('click',()=>mutate(async()=>{
      await api({action:'verify',id:selectedId});await load('参考解通过，常见错误被用例检出。');
    }));
    root.querySelector('#custom-publish')?.addEventListener('click',()=>mutate(async()=>{
      await api({action:'publish',id:selectedId});await load('题目版本已发布。');
    }));
    root.querySelectorAll('[data-custom-assign]').forEach(form=>form.onsubmit=event=>{
      event.preventDefault();mutate(async()=>{
        await api({action:'assign',versionId:form.dataset.customAssign,learner:form.elements.learner.value});await load('题目已发给学员。');
      });
    });
    root.querySelectorAll('[data-custom-share]').forEach(button=>button.onclick=()=>mutate(async()=>{
      await api({action:'share',versionId:button.dataset.customShare,shared:button.dataset.shared!=='true'});await load('共备状态已更新。');
    }));
    root.querySelectorAll('[data-custom-copy]').forEach(button=>button.onclick=()=>mutate(async()=>{
      selectedId=(await api({action:'copy',versionId:button.dataset.customCopy})).id;await load('已复制为独立草稿。');
    }));
  }
  function studentMarkup() {
    if(!model.tasks.length)return '<p>暂无教师发来的小题。</p>';
    const task=model.tasks.find(item=>item.id===selectedId)||model.tasks[0];
    return `<label class="field-label">选择题目<select class="text-field" id="custom-picker">${model.tasks.map(item=>
      `<option value="${item.id}" ${task===item?'selected':''}>${esc(item.title)} · 第 ${item.version} 版</option>`).join('')}</select></label>
      <p>${esc(task.brief)}</p><p>公开示例</p><ul>${task.examples.map(example=>`<li>solve(${example.input}) → ${example.expected}</li>`).join('')}</ul>
      <form id="custom-answer" class="club-fields"><label class="field-label">代码<textarea class="text-field" name="code" rows="9" required maxlength="8000">${esc(drafts.get(task.id)??task.latest?.code??task.starter)}</textarea></label>
      <button>运行验收</button></form><p>${task.latest?(task.latest.passed?'检查通过':esc(task.latest.error||'部分用例未通过')):'等待作答'}</p>`;
  }
  function bindStudent() {
    const picker=root.querySelector('#custom-picker');
    if(!picker)return;
    picker.onchange=()=>{selectedId=picker.value;draw();};
    const form=root.querySelector('#custom-answer'),field=form.elements.code;
    editor=bindCodeEditor(field);
    field.oninput=()=>drafts.set(picker.value,field.value);
    form.onsubmit=event=>{
      event.preventDefault();
      mutate(async()=>{const result=await api({action:'check',id:picker.value,code:field.value});await load(result.passed?'验收通过。':'已记录本次验收。');});
    };
  }
  async function load(message) {
    model=await api({action:teacher?'teacher':'student'});
    draw(message);
  }
  async function mutate(work) {
    if(busy||disposed)return;
    busy=true;
    const controls=[...root.querySelectorAll('button,input,select,textarea')].filter(control=>!control.disabled);
    controls.forEach(control=>{control.disabled=true;});
    try {await work();} catch(error) {
      if(!disposed){
        const status=root.querySelector('#custom-status');
        if(status)status.textContent=error.message;
        else {
          root.textContent=error.message+' ';
          const retry=document.createElement('button');retry.textContent='重试';retry.onclick=()=>mutate(load);root.append(retry);
        }
      }
    } finally {busy=false;controls.forEach(control=>{control.disabled=false;});}
  }
  mutate(load);
  return {async beforeLeave(){if(busy)throw new Error('题目正在保存或验收。');},dispose(){disposed=true;editor?.dispose();}};
}
