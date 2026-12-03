import {bindCodeEditor} from './code-editor.js';
import {createInventoryPortDebug} from './inventory-port-debug.js';
import {pendingRequest} from './pending-request.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const pretty=value=>escape(JSON.stringify(value,null,2));
const results={passed:'通过',failed:'结果不同',unavailable:'未取得结果'};
const request=step=>step.method+' '+step.path+(step.body?' '+JSON.stringify(step.body):'');
const response=value=>value?value.status+' '+JSON.stringify(value.body):'未取得响应';
const actionNames={sample:'公开样例',check:'独立验收',deliver:'交付验收'};
const diagnostics={
  'runtime-unsupported':'Python 版本低于任务要求', 'runtime-unavailable':'Python 无法启动，请检查本机运行环境',
  'process-error':'执行进程返回错误', timeout:'执行超时', interrupted:'执行中断',
  'invalid-trace':'未读到完整的 HTTP 响应记录'
};

export function bindInventoryPort({post,deviceStore,projectPath}) {
  const root=document.querySelector('#inventory-port-root');
  const key='devlabs-inventory-port:'+projectPath;
  const pending=pendingRequest(key+':run');
  let model,backup,busy=false,disposed=false,sampleId,editors=[];
  const debug=createInventoryPortDebug({post,runRequest,deviceStore,storageKey:key+':case',
    getContext:()=>({revision:model.revision,edited:Boolean(backup)}),
    onState:value=>{model=value;},
    onLocate:({file,line})=>editors[model.files.indexOf(file)]?.locate(line)});
  try { backup=JSON.parse(deviceStore.getItem(key)); } catch {}
  function store(value) {
    backup=value;
    try {
      if (value) deviceStore.setItem(key,JSON.stringify(value));
      else deviceStore.removeItem(key);
    } catch {}
  }
  function showPending() {
    const controls=root.querySelector('[data-port-pending]');
    if (controls) controls.hidden=!pending.current;
  }
  async function runRequest(body) {
    if (pending.current) throw new Error('请先处理上次待确认的运行。');
    pending.set({...body,requestId:crypto.randomUUID()});
    return confirmRun();
  }
  async function confirmRun() {
    try {
      const result=await post('/api/inventory-port',pending.current);
      if (result.receipt?.requestId!==pending.current.requestId) throw new Error('未收到本次运行回执。');
      pending.set(null);
      return result;
    } finally {showPending();}
  }
  function draw(message='') {
    editors.forEach(editor=>editor.dispose());
    if (backup&&model.files.every(file=>backup.draft[file]===model.draft[file])) store(null);
    const complete=model.status==='completed';
    const conflict=Boolean(backup&&(complete||backup.revision!==model.revision));
    const draft=conflict?model.draft:backup?.draft||model.draft;
    const sample=model.samples.find(item=>item.id===(sampleId||model.latestSample?.sampleId))||model.samples[0];
    sampleId=sample.id;
    const sampleResult=model.latestSample?.sampleId===sample.id?model.latestSample:null;
    const training=model.trainingResult;
    const publicOpen=root.querySelector('#port-public')?.open;
    root.innerHTML=`<div class="intro"><div><h1>${escape(model.title)}</h1><p>${escape(model.brief)}</p></div></div>
      <section class="panel below-body club-body port-panel">
        <p>JavaScript 对照提交 <code>${escape(model.sourceCommit)}</code>${complete?` · Python 交付 <code>${escape(model.commit)}</code>`:''}</p>
        <details open><summary>JavaScript 与 Python 的接口契约</summary>
          <dl class="port-contract">${model.contract.map(item=>`<div><dt>${escape(item.operation)}</dt><dd>
            <code>${escape(item.js)}</code><code>${escape(item.python)}</code><p>${escape(item.behavior)}</p></dd></div>`).join('')}</dl></details>
        <details><summary>本机练习仓库</summary><p class="path">${escape(model.directory)}</p></details>
        ${conflict?`<details class="retest-conflict" open><summary>比较本机与浏览器草稿</summary>
          <div class="club-draft-sides">${[[model.draft,'服务器版本'],[backup.draft,'浏览器版本']].map(([value,label])=>
            `<div><h3>${label}</h3>${model.files.map(file=>`<p>${escape(file)}</p><pre>${escape(value[file])}</pre>`).join('')}</div>`).join('')}</div>
          ${complete?'':'<div class="actions"><button data-port-resolve="server">采用服务器版本</button><button data-port-resolve="local">继续编辑浏览器版本</button></div>'}
        </details>`:''}
        ${model.files.map((file,index)=>`<label class="field-label">${escape(file)}
          <textarea data-port-file="${escape(file)}" class="text-field" rows="${index===0?10:5}" maxlength="16000" spellcheck="false"></textarea></label>`).join('')}
        ${complete?'':`<div class="actions">
          <button data-port-action="save" ${conflict?'disabled':''}>同步草稿</button>
          <button data-port-action="open">读取服务器草稿</button>
          <button data-port-action="check" ${conflict?'disabled':''}>独立验收</button>
          <button data-port-action="deliver" ${conflict?'disabled':''}>验收并创建 Git 提交</button>
        </div>`}
        <p id="inventory-port-status" role="status">${escape(message||(backup&&!conflict?'当前是浏览器草稿。':''))}</p>
        <div data-port-pending ${pending.current?'':'hidden'}>
          <p>上次运行尚待确认。可以找回已保存结果，或重新执行原请求。</p>
          <button data-port-retry>恢复上次运行</button>
          <button data-port-forget>移除本页待确认请求</button>
        </div>
        <details id="port-public" ${publicOpen||sampleResult?'open':''}><summary>查看公开样例与响应对照</summary>
          <label class="field-label">公开样例<select id="port-sample" class="text-field">${model.samples.map(item=>
            `<option value="${escape(item.id)}" ${item.id===sampleId?'selected':''}>${escape(item.title)}</option>`).join('')}</select></label>
          <p>初始库存 <code>${pretty(sample.initial)}</code></p>
          ${complete?'':`<button data-port-action="sample" ${conflict?'disabled':''}>运行公开样例</button>`}
          ${sampleResult&&(sampleResult.revision!==model.revision||backup)?'<p class="muted">以下响应来自此前运行的草稿。</p>':''}
          <ol class="port-trace">${sample.steps.map((step,index)=>`<li><code>${escape(request(step))}</code>
            <p>预期 ${escape(response(step.expected))}</p>${sampleResult?`<p>JavaScript ${escape(response(sampleResult.js?.[index]))}</p>
              <p>Python ${escape(response(sampleResult.python?.[index]))}</p>`:''}</li>`).join('')}</ol>
        </details>
        ${!complete&&model.practice.length?`<section class="port-practice"><h3>按验收结果练习</h3>
          ${model.practice.map(item=>`<details ${training?.skill===item.id?'open':''}><summary>${escape(item.title)}</summary>
            <p>初始库存 <code>${pretty(item.initial)}</code></p>
            <ol class="port-trace">${item.steps.map((step,index)=>`<li><code>${escape(request(step))}</code>
              ${index===item.predictionStep?'<strong> · 预测这一步的状态码</strong>':''}</li>`).join('')}</ol>
            <form class="actions" data-port-training="${escape(item.id)}">
              <label>预测状态码<select name="prediction" class="text-field" required><option value="">选择</option>
                ${item.options.map(value=>`<option>${value}</option>`).join('')}</select></label><button>运行 JavaScript 对照</button></form>
            ${training?.skill===item.id?`<p aria-live="polite">预测 ${training.prediction} · 实际 ${training.actual??'未取得响应'}</p>`:''}
          </details>`).join('')}</section>`:''}
        ${model.attempts.length?`<details ${message?'open':''}><summary>最近的运行记录（${model.attempts.length}）</summary>
          <ol class="learning-list">${model.attempts.slice().reverse().map(attempt=>`<li><div>
            <strong>${actionNames[attempt.action]} · ${attempt.passed?'全部通过':'还有检查待处理'}</strong>
            <p>${escape(new Date(attempt.at).toLocaleString('zh-CN'))}${attempt.revision===model.revision&&!backup?' · 当前草稿':''}</p>
            ${attempt.deliveryError?`<p>${escape(attempt.deliveryError)}</p>`:''}
            ${[['js','JavaScript'],['python','Python']].filter(([key])=>attempt.diagnostics?.[key]).map(([key,label])=>
              `<p>${label} · ${escape(diagnostics[attempt.diagnostics[key]])}</p>`).join('')}
            <ul>${attempt.checks.map(check=>`<li>${escape(check.title)} · JavaScript ${results[check.js]} · Python ${results[check.python]}
              ${check.parity===null?'':check.parity?' · 两端一致':' · 两端不同'}</li>`).join('')}</ul>
          </div></li>`).join('')}</ol></details>`:''}
      </section><div data-port-debug-placeholder></div>`;
    const fields=[...root.querySelectorAll('[data-port-file]')];
    for (const field of fields) {
      field.value=draft[field.dataset.portFile];
      field.readOnly=conflict||complete;
      field.oninput=()=>{
        store({revision:model.revision,draft:readDraft()});
        root.querySelector('#inventory-port-status').textContent='已编辑草稿，可同步后从其他设备继续。';
      };
    }
    editors=fields.map(bindCodeEditor);
    root.querySelector('[data-port-debug-placeholder]').replaceWith(debug.root);
    debug.update(model);
    root.querySelector('#port-sample').onchange=event=>{
      sampleId=event.target.value;draw();root.querySelector('#port-sample').focus();
    };
    for (const button of root.querySelectorAll('[data-port-action]')) button.onclick=()=>run(button.dataset.portAction);
    root.querySelector('[data-port-retry]').onclick=()=>run('retry');
    root.querySelector('[data-port-forget]').onclick=()=>{
      if (busy||debug.busy) return;
      pending.set(null);showPending();
      root.querySelector('#inventory-port-status').textContent='已移除本页待确认请求。';
    };
    for (const button of root.querySelectorAll('[data-port-resolve]')) button.onclick=()=>{
      store(button.dataset.portResolve==='server'?null:{revision:model.revision,draft:backup.draft});draw();
    };
    for (const form of root.querySelectorAll('[data-port-training]')) form.onsubmit=event=>{
      event.preventDefault();
      run('train',{skill:form.dataset.portTraining,prediction:Number(form.elements.prediction.value)});
    };
  }
  function readDraft() {
    return Object.fromEntries([...root.querySelectorAll('[data-port-file]')].map(field=>[field.dataset.portFile,field.value]));
  }
  async function run(action,training) {
    if (busy||disposed||debug.busy) return;
    if (action==='retry'&&!pending.current) return;
    const recovered=action==='retry'?pending.current:null;
    const body=recovered||(action==='open'?{action}:training?{action,...training}:
      {action,revision:model.revision,draft:readDraft(),sampleId});
    busy=true;
    const controls=[...root.querySelectorAll('button:not(:disabled), textarea, select')];
    controls.forEach(element=>{element.disabled=true;});
    try {
      model=recovered?await confirmRun():['sample','check','deliver'].includes(action)?
        await runRequest(body):await post('/api/inventory-port',body);
      if (disposed) return;
      if (!['open','train','retry'].includes(action)) store(null);
      const last=model.attempt;
      const message=recovered?(last?.deliveryError||'已恢复上次运行。'):
        action==='save'?'草稿已同步。':action==='open'||action==='train'?'':last?.deliveryError||
        (model.commit?'已创建 Git 提交。':last?.runtime!=='ready'?'Python 需要先通过设备预检。':'本次运行已记录。');
      draw(message);
    } catch (error) {
      if (disposed) return;
      const status=root.querySelector('#inventory-port-status');
      if (status) status.textContent=error.message;
      else {
        root.innerHTML=`<p role="alert">${escape(error.message)}</p><button>重新打开</button>`;
        root.querySelector('button').onclick=()=>run('open');
      }
    } finally {
      busy=false;
      controls.forEach(element=>{element.disabled=false;});
    }
  }
  run('open');
  return {async beforeLeave(){if(busy||debug.busy)throw new Error('迁移任务正在保存或运行。');},
    dispose(){disposed=true;editors.forEach(editor=>editor.dispose());}};
}
