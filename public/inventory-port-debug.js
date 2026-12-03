const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const json=value=>JSON.stringify(value);
const ops={reserve:'预留',release:'撤销',stock:'查看库存'};
const kinds={sample:'公开样例',custom:'自建反例',rerun:'提交重跑'};
const coverageLabels={matched:'预测与对照一致',incorrect:'预测与对照不同',unavailable:'未取得完整响应',
  detected:'已识别',missed:'未识别',current:'当前版本',outdated:'历史版本',archived:'已归档',conflict:'交付与参考契约不一致'};
const requestText=step=>step.method+' '+step.path+(step.body?' '+json(step.body):'');
function download(evidence,filename) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(evidence,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const diagnostics={'runtime-unsupported':'Python 版本低于任务要求','runtime-unavailable':'Python 无法启动',
  'process-error':'执行进程返回错误',timeout:'执行超时',interrupted:'执行中断',
  'invalid-trace':'响应记录不完整'};
const blankStep=()=>({operation:'stock',order:'',goods:'[]',status:'',stock:''});
const blankCase=()=>({title:'',initial:'{}',steps:[blankStep()]});

function draftFrom(scenario) {
  return {title:scenario.title,initial:json(scenario.initial),steps:scenario.steps.map(step=>{
    const prediction=step.prediction||step.expected||{};
    return {operation:step.method==='POST'?'reserve':step.method==='DELETE'?'release':'stock',
      order:step.path.split('/')[2]||'',goods:json(step.body||[]),status:prediction.status??'',
      stock:step.method==='GET'&&prediction.body?json(prediction.body):''};
  })};
}

function scenarioOf(draft) {
  const parse=(text,label)=>{
    try {return JSON.parse(text);}
    catch {throw new Error(label+'需要使用有效的 JSON。');}
  };
  return {title:draft.title,initial:parse(draft.initial,'初始库存'),steps:draft.steps.map((step,index)=>({
    operation:step.operation,order:step.order,
    ...(step.operation==='reserve'?{goods:parse(step.goods,'第 '+(index+1)+' 步的商品行')}:{ }),
    ...(step.status===''?{}:{status:Number(step.status)}),
    ...(step.operation==='stock'&&step.stock.trim()?{stock:parse(step.stock,'第 '+(index+1)+' 步的库存预测')}:{})
  }))};
}

export function createInventoryPortDebug({post,runRequest,getContext,onState,onLocate,deviceStore,storageKey}) {
  const root=document.createElement('section');
  root.id='port-debug';
  root.className='panel below-body club-body port-panel port-debug';
  let model,run,caseId='',caseVersion,draft=blankCase(),stepIndex=0,filter='all',message='',busy=false;
  let requestedRun=new URLSearchParams(location.search).get('run');
  try {
    const saved=JSON.parse(deviceStore.getItem(storageKey));
    if (saved?.draft?.steps?.length>0&&saved.draft.steps.length<=12) {
      ({caseId,caseVersion,draft}=saved);
    }
  } catch {}
  const selected=new Set();
  const coverageSelected=new Set();
  let coverageRun,lesson;
  let includeLogs=false;
  function rememberDraft() {
    try {deviceStore.setItem(storageKey,JSON.stringify({caseId,caseVersion,draft}));} catch {}
  }
  const currentCase=()=>model.savedCases.find(item=>item.id===caseId);
  const send=body=>post('/api/inventory-port',body);
  const readResponse=value=>value?escape(value.status+' '+json(value.body)):'未取得响应';
  const isCurrent=()=>run?.revision===getContext().revision&&!getContext().edited;
  function coverageMarkup() {
    const records=model.coverage.records.slice().reverse();
    if (!records.length) return '';
    const faults=Object.entries(model.coverage.faults);
    const chosen=records.filter(item=>coverageSelected.has(item.id));
    const report=coverageRun;
    return `<section class="port-replay">
      <h3>反例验证力</h3>
      <label class="field-label">验证记录<select class="text-field" data-coverage-read>
        <option value="">选择一条记录</option>
        ${records.map(item=>`<option value="${escape(item.id)}" ${item.id===report?.id?'selected':''}>
          ${escape(item.title)} · 版本 ${item.version} · ${coverageLabels[item.status]}</option>`).join('')}
      </select></label>
      ${report?`<p>${escape(report.scenario.title)} · ${coverageLabels[report.reference.status]}
        ${report.reference.step?` · 第 ${report.reference.step} 步 <code>${readResponse(report.reference.actual)}</code>`:''}</p>
        <ul>${report.results.map(item=>{
          const step=report.scenario.steps[item.step-1];
          return `<li><strong>${escape(item.title)} · ${coverageLabels[item.status]}</strong>
            ${step?`<p>第 ${item.step} 步 <code>${escape(requestText(step))}</code></p>
              <p>预测 <code>${escape(json(step.prediction))}</code> · 对照 ${readResponse(item.reference)} · 缺陷版本 ${readResponse(item.actual)}</p>`:''}
            ${item.status==='missed'?`<button data-coverage-lesson="${escape(item.id)}">打开匹配补练</button>`:''}</li>`;
        }).join('')}</ul>`:''}
      ${lesson?`<section class="port-replay"><h4>${escape(lesson.title)}</h4><p>初始库存 <code>${escape(json(lesson.initial))}</code></p>
        <ol>${lesson.steps.map(step=>`<li><code>${escape(requestText(step))}</code></li>`).join('')}</ol>
        ${lesson.practice?`<p>预测第 ${lesson.practice.prediction} 步 · 首次差异出现在第 ${lesson.practice.actual} 步</p>`:''}
        <form data-coverage-practice class="actions"><label>预测最先出现差异的步骤
          <input class="text-field" type="number" min="1" max="${lesson.steps.length}" name="prediction" required></label>
          <button>运行补练</button></form></section>`:''}
      <details data-coverage-summary ${root.querySelector('[data-coverage-summary]')?.open?'open':''}>
        <summary>比较和导出验证记录</summary>
        <fieldset class="club-fields"><legend>选择用于汇总的记录</legend>
          ${records.map(item=>`<label><input type="checkbox" data-coverage-select="${escape(item.id)}" ${coverageSelected.has(item.id)?'checked':''}>
            ${escape(item.title)} · 版本 ${item.version} · ${coverageLabels[item.status]}</label>`).join('')}
        </fieldset>
        ${chosen.length?`<ul>${faults.map(([id,title])=>{
          const tested=chosen.filter(item=>item.results.some(row=>row.id===id&&['detected','missed'].includes(row.status)));
          return `<li>${escape(title)} · 已识别 ${tested.filter(item=>item.results.some(row=>row.id===id&&row.status==='detected')).length} / 已取得结果 ${tested.length}</li>`;
        }).join('')}</ul>`:''}
        <button data-coverage-download ${chosen.length?'':'disabled'}>导出选定验证记录 JSON</button>
      </details></section>`;
  }
  function draw() {
    rememberDraft();
    const active=currentCase();
    const visible=model.debugRuns.filter(entry=>filter==='all'||(filter==='current'?entry.revision===model.revision:entry.kind===filter));
    const current=run?.scenario.steps[stepIndex];
    const previousStock=rows=>{
      const position=run.scenario.steps.findLastIndex((step,index)=>step.path==='/stock'&&index<=stepIndex&&rows?.[index]?.status===200);
      return position===-1?'尚未观测':escape(json(rows[position].body));
    };
    const editorOpen=root.querySelector('[data-case-editor]')?.open;
    root.innerHTML=`<h2>反例与运行回放</h2>
      <details data-case-editor ${editorOpen?'open':''}><summary>编写和管理反例</summary>
        <div class="actions">
          <label class="field-label">已保存的反例<select class="text-field" id="port-case-select">
            <option value="">新反例</option>${model.savedCases.map(item=>`<option value="${escape(item.id)}" ${item.id===caseId?'selected':''}>
              ${escape(item.title)} · 版本 ${item.version}${item.archived?' · 已归档':''}</option>`).join('')}</select></label>
          <label class="field-label">从公开样例复制<select class="text-field" id="port-case-copy"><option value="">选择样例</option>
            ${model.samples.map(item=>`<option value="${escape(item.id)}">${escape(item.title)}</option>`).join('')}</select></label>
        </div>
        <form data-case-form class="club-fields">
          <label class="field-label">反例标题<input class="text-field" name="title" maxlength="80" required value="${escape(draft.title)}"></label>
          <label class="field-label">初始库存（JSON 对象）<textarea class="text-field" rows="2" name="initial" maxlength="2400" required>${escape(draft.initial)}</textarea></label>
          ${draft.steps.map((step,index)=>`<fieldset class="port-case-step" data-case-step="${index}"><legend>第 ${index+1} 步</legend>
            <label class="field-label">操作<select class="text-field" data-case-field="operation">
              ${Object.entries(ops).map(([id,label])=>`<option value="${id}" ${step.operation===id?'selected':''}>${label}</option>`).join('')}</select></label>
            ${step.operation!=='stock'?`<label class="field-label">请求编号<input class="text-field" maxlength="60" required data-case-field="order" value="${escape(step.order)}"></label>`:''}
            ${step.operation==='reserve'?`<label class="field-label">商品行（JSON 数组）<textarea class="text-field" rows="2" maxlength="3200" data-case-field="goods" required>${escape(step.goods)}</textarea></label>`:''}
            <label class="field-label">预测状态码<input class="text-field" type="number" min="100" max="599" data-case-field="status" value="${escape(step.status)}"></label>
            ${step.operation==='stock'?`<label class="field-label">预测库存（JSON 对象）<textarea class="text-field" rows="2" maxlength="2400" data-case-field="stock">${escape(step.stock)}</textarea></label>`:''}
            <div class="actions">
              <button type="button" data-step-move="${index}" data-offset="-1" ${index===0?'disabled':''}>上移</button>
              <button type="button" data-step-move="${index}" data-offset="1" ${index===draft.steps.length-1?'disabled':''}>下移</button>
              <button type="button" data-step-remove="${index}" ${draft.steps.length===1?'disabled':''}>移除</button>
            </div></fieldset>`).join('')}
          <div class="actions"><button type="button" data-step-add ${draft.steps.length>=12?'disabled':''}>添加一步</button>
            ${active?.archived?'':'<button>保存反例与预测</button>'}</div>
        </form>
        ${active?`<div class="actions"><button data-case-archive>${active.archived?'恢复反例':'归档反例'}</button>
          ${active.archived?'':model.commit?`<label class="field-label">Python 交付提交<select id="port-rerun-commit" class="text-field">
            <option value="${escape(model.commit)}">${escape(model.commit.slice(0,12))}</option></select></label>
            <button data-case-run>按提交重跑已保存版本</button>`:'<button data-case-run>运行已保存版本</button>'}
          ${active.archived?'':'<button data-coverage-run>检查已保存反例能否发现缺陷</button>'}</div>`:''}
      </details>
      ${coverageMarkup()}
      ${model.debugRuns.length?`<div class="actions">
        <label class="field-label">筛选运行<select class="text-field" id="port-run-filter">
          ${Object.entries({all:'全部',current:'当前草稿',...kinds}).map(([id,label])=>
            `<option value="${id}" ${filter===id?'selected':''}>${label}</option>`).join('')}</select></label>
        <label class="field-label">回放运行<select class="text-field" id="port-run-select"><option value="">选择一条运行</option>
          ${visible.slice().reverse().map(entry=>`<option value="${escape(entry.id)}" ${run?.id===entry.id?'selected':''}>
            ${escape(entry.title)} · ${escape(entry.revision.slice(0,8))} · ${escape(new Date(entry.at).toLocaleString('zh-CN'))}</option>`).join('')}</select></label>
      </div>`:''}
      ${run&&current?`<section class="port-replay">
        <h3>${escape(run.scenario.title)} · ${kinds[run.kind]}</h3>
        <p>草稿版本 <code>${escape(run.revision.slice(0,12))}</code>${run.scenario.version?' · 反例版本 '+run.scenario.version:''}
          ${run.commit?` · Python 提交 <code>${escape(run.commit.slice(0,12))}</code>`:''}</p>
        ${run.execution?`<p>JavaScript 对照 <code>${escape(run.sourceCommit?.slice(0,12))}</code>
          ${[['js','Node.js'],['python','Python']].map(([key,label])=>run.execution[key].version?
            ` · ${label} ${escape(run.execution[key].version)}${run.execution[key].elapsedMs==null?'':' · '+run.execution[key].elapsedMs+' ms'}`:'').join('')}</p>`:''}
        ${[['js','JavaScript'],['python','Python']].map(([key,label])=>{
          const index=run.mismatch?.[key];
          const issue=diagnostics[run.diagnostics?.[key]];
          return (issue?`<p>${label} · ${issue}</p>`:'')+
            (Number.isInteger(index)&&index>=0?`<button data-replay-to="${index}">${label} 首个差异 · 第 ${index+1} 步</button>`:'');
        }).join('')}
        ${run.location?`<p>Python 错误 · ${escape(run.location.file)} 第 ${run.location.line} 行
          ${isCurrent()?'<button type="button" data-port-locate>跳到代码</button>':''}</p>`:''}
        <div class="actions"><button data-replay="-1" ${stepIndex===0?'disabled':''}>上一步</button>
          <span aria-live="polite">第 ${stepIndex+1} / ${run.scenario.steps.length} 步</span>
          <button data-replay="1" ${stepIndex===run.scenario.steps.length-1?'disabled':''}>下一步</button></div>
        <p><code>${escape(current.method+' '+current.path+(current.body?' '+json(current.body):''))}</code></p>
        <dl class="port-run-responses">
          <div><dt>${run.kind==='sample'?'预期':'运行前预测'}</dt><dd>${escape(json(current.prediction||current.expected||{}))}</dd></div>
          <div><dt>JavaScript 响应</dt><dd>${readResponse(run.js?.[stepIndex])}</dd></div>
          <div><dt>Python 响应</dt><dd>${readResponse(run.python?.[stepIndex])}</dd></div>
        </dl>
        <p>最近实际查询库存 · JavaScript ${previousStock(run.js)} · Python ${previousStock(run.python)}</p>
        ${[['js','JavaScript'],['python','Python']].map(([key,label])=>{
          const logs=run.logs?.[key];
          return logs&&(logs.stdout||logs.stderr||logs.truncated)?`<details><summary>${label} 调试输出</summary>
            ${logs.stdout?`<p>标准输出</p><pre class="port-run-log">${escape(logs.stdout)}</pre>`:''}
            ${logs.stderr?`<p>标准错误</p><pre class="port-run-log">${escape(logs.stderr)}</pre>`:''}
            ${logs.truncated?'<p>日志已达到保留上限。</p>':''}</details>`:'';
        }).join('')}
      </section>`:''}
      ${visible.length?`<details data-run-export ${root.querySelector('[data-run-export]')?.open?'open':''}><summary>选择运行记录导出</summary>
        <fieldset class="club-fields"><legend>运行记录（已选 ${selected.size} 条）</legend>
          ${visible.slice().reverse().map(entry=>`<label><input type="checkbox" data-export-run="${escape(entry.id)}" ${selected.has(entry.id)?'checked':''}>
            ${escape(entry.title)} · ${kinds[entry.kind]} · ${escape(entry.revision.slice(0,8))}</label>`).join('')}
        </fieldset><label><input type="checkbox" data-export-logs ${includeLogs?'checked':''}> 包含调试输出</label>
        <button data-export-records ${selected.size?'':'disabled'}>导出选定记录 JSON</button></details>`:''}
      <p data-port-debug-status role="status">${escape(message)}</p>`;
    bind();
  }
  function bind() {
    const pick=root.querySelector('#port-case-select');
    pick.onchange=()=>{
      caseId=pick.value;
      const item=currentCase();
      caseVersion=item?.version;
      draft=item?draftFrom(item):blankCase();
      draw();root.querySelector('#port-case-select').focus();
    };
    root.querySelector('#port-case-copy').onchange=event=>{
      const sample=model.samples.find(item=>item.id===event.target.value);
      if (!sample) return;
      caseId='';caseVersion=undefined;draft=draftFrom(sample);draft.title+=' · 自建反例';draw();
      root.querySelector('[name=title]').focus();
    };
    const form=root.querySelector('[data-case-form]');
    form.oninput=event=>{
      const field=event.target;
      const step=field.closest('[data-case-step]');
      if (step&&field.dataset.caseField) draft.steps[Number(step.dataset.caseStep)][field.dataset.caseField]=field.value;
      else if (['title','initial'].includes(field.name)) draft[field.name]=field.value;
      rememberDraft();
      if (step&&field.dataset.caseField==='operation') {
        const index=Number(step.dataset.caseStep);
        draw();root.querySelector('[data-case-step="'+index+'"] [data-case-field=operation]').focus();
      }
    };
    form.onsubmit=event=>{
      event.preventDefault();
      execute(async()=>{
        return send({action:'case-save',caseId:caseId||undefined,version:caseVersion,scenario:scenarioOf(draft)});
      },'已保存反例和预测。');
    };
    root.querySelector('[data-step-add]').onclick=()=>{draft.steps.push(blankStep());draw();
      root.querySelector('[data-case-step]:last-of-type select')?.focus();};
    for (const button of root.querySelectorAll('[data-step-remove]')) button.onclick=()=>{
      draft.steps.splice(Number(button.dataset.stepRemove),1);draw();
    };
    for (const button of root.querySelectorAll('[data-step-move]')) button.onclick=()=>{
      const from=Number(button.dataset.stepMove),to=from+Number(button.dataset.offset);
      [draft.steps[from],draft.steps[to]]=[draft.steps[to],draft.steps[from]];draw();
    };
    const archive=root.querySelector('[data-case-archive]');
    if (archive) archive.onclick=()=>execute(()=>{
      const item=currentCase();
      return send({action:'case-archive',caseId:item.id,version:caseVersion,archived:!item.archived});
    },'已更新归档状态。');
    const runCase=root.querySelector('[data-case-run]');
    if (runCase) runCase.onclick=()=>execute(()=>{
      const item=currentCase(),context=getContext();
      if (!model.commit&&context.edited) throw new Error('请先同步当前代码草稿。');
      return runRequest({action:model.commit?'case-rerun':'case-run',caseId:item.id,version:caseVersion,
        commit:root.querySelector('#port-rerun-commit')?.value,revision:context.revision});
    },'运行已记录。');
    const runFilter=root.querySelector('#port-run-filter');
    if (runFilter) runFilter.onchange=event=>{filter=event.target.value;draw();root.querySelector('#port-run-filter').focus();};
    const runSelect=root.querySelector('#port-run-select');
    if (runSelect) runSelect.onchange=event=>{
      if (event.target.value) execute(()=>send({action:'debug-read',runId:event.target.value}),'');
      else {run=null;draw();}
    };
    for (const button of root.querySelectorAll('[data-replay]')) button.onclick=()=>{
      stepIndex+=Number(button.dataset.replay);
      const direction=button.dataset.replay;
      draw();(root.querySelector('[data-replay="'+direction+'"]:not(:disabled)')||
        root.querySelector('[data-replay]:not(:disabled)'))?.focus();
    };
    for (const button of root.querySelectorAll('[data-replay-to]')) button.onclick=()=>{
      stepIndex=Number(button.dataset.replayTo);draw();
      root.querySelector('[data-replay-to="'+stepIndex+'"]')?.focus();
    };
    const locator=root.querySelector('[data-port-locate]');
    if (locator) locator.onclick=()=>{
      if (isCurrent()) onLocate(run.location);
      else {message='代码草稿已变化，请重新运行后再定位。';draw();}
    };
    for (const checkbox of root.querySelectorAll('[data-export-run]')) checkbox.onchange=()=>{
      if (checkbox.checked) selected.add(checkbox.dataset.exportRun);
      else selected.delete(checkbox.dataset.exportRun);
      const id=checkbox.dataset.exportRun;draw();root.querySelector('[data-export-run="'+CSS.escape(id)+'"]')?.focus();
    };
    const exportButton=root.querySelector('[data-export-records]');
    const logsChoice=root.querySelector('[data-export-logs]');
    if (logsChoice) logsChoice.onchange=()=>{includeLogs=logsChoice.checked;};
    if (exportButton) exportButton.onclick=()=>execute(async()=>{
      const evidence=await send({action:'debug-export',runIds:[...selected],includeLogs});
      download(evidence,'devlabs-inventory-debug.json');
    },'');
    root.querySelector('[data-coverage-run]')?.addEventListener('click',()=>execute(()=>
      runRequest({action:'coverage-run',caseId,version:caseVersion}),'反例验证已记录。'));
    root.querySelector('[data-coverage-read]')?.addEventListener('change',event=>{
      lesson=null;
      if (event.target.value) execute(()=>send({action:'coverage-read',runId:event.target.value}),'');
      else {coverageRun=null;draw();}
    });
    for (const button of root.querySelectorAll('[data-coverage-lesson]')) button.onclick=()=>execute(async()=>{
      const request={runId:coverageRun.id,fault:button.dataset.coverageLesson};
      const result=await send({action:'coverage-lesson',...request});
      lesson={...result.lesson,...request};
    },'');
    const practice=root.querySelector('[data-coverage-practice]');
    if (practice) practice.onsubmit=event=>{
      event.preventDefault();
      execute(async()=>{
        const result=await send({action:'coverage-practice',runId:lesson.runId,fault:lesson.fault,
          prediction:Number(practice.elements.prediction.value)});
        lesson={...lesson,practice:result.practice};
      },'补练已记录。');
    };
    for (const checkbox of root.querySelectorAll('[data-coverage-select]')) checkbox.onchange=()=>{
      const id=checkbox.dataset.coverageSelect;
      if (checkbox.checked) coverageSelected.add(id);
      else coverageSelected.delete(id);
      draw();root.querySelector('[data-coverage-select="'+CSS.escape(id)+'"]')?.focus();
    };
    root.querySelector('[data-coverage-download]')?.addEventListener('click',()=>execute(async()=>{
      const evidence=await send({action:'coverage-export',runIds:[...coverageSelected]});
      download(evidence,'devlabs-inventory-coverage.json');
    },''));
  }
  async function execute(work,success) {
    if (busy) return;
    busy=true;
    const controls=[...root.querySelectorAll('button:not(:disabled), textarea, input, select')];
    controls.forEach(control=>{control.disabled=true;});
    message='';
    root.querySelector('[data-port-debug-status]').textContent='正在读取或运行…';
    try {
      const result=await work();
      if (!root.isConnected) return;
      message=success;
      if (result?.debugRuns) {onState(result);update(result);}
      else if (result?.run) {run=result.run;stepIndex=0;draw();}
      else if (result?.coverageRun) {coverageRun=result.coverageRun;draw();}
      else draw();
    } catch (error) {
      message=error.message;
      if (root.isConnected) root.querySelector('[data-port-debug-status]').textContent=message;
    } finally {busy=false;controls.forEach(control=>{control.disabled=false;});}
  }
  function update(next) {
    model=next;
    if (next.debugRun) {run=next.debugRun;stepIndex=0;}
    if (next.coverageRun) {coverageRun=next.coverageRun;lesson=null;}
    if (next.selectedCase) {
      caseId=next.selectedCase;
      const item=currentCase();
      caseVersion=item.version;
      draft=draftFrom(item);
    }
    draw();
    if (requestedRun) {
      const id=requestedRun;
      requestedRun=null;
      if (next.debugRuns.some(entry=>entry.id===id)) {
        execute(()=>send({action:'debug-read',runId:id}),'').then(()=>{
          if (root.isConnected) root.querySelector('.port-replay')?.scrollIntoView();
        });
      }
    }
  }
  return {root,update,get busy(){return busy;}};
}
