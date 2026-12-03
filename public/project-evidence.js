import {apiFetch,session} from './account-api.js';
import {downloadProjectProgress,projectDueText} from './project-progress.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const kinds={delivery:'交付',check:'验收',recheck:'复查',revision:'修订',run:'反例或样例运行',coverage:'反例验证力',assessment:'独立任务'};
const results={passed:'通过',failed:'未通过',unavailable:'未取得结果',recorded:'已记录',ended:'已结束'};
const checkResults={...results,detected:'已识别',missed:'未识别'};
const phases={completed:'已交付',started:'进行中',available:'可以开始',locked:'待开放',scheduled:'等待复测日',unknown:'交付日期待确认'};
const availability={available:'可读取','repository-missing':'练习仓库缺失','commit-missing':'提交对象缺失或无法唯一定位',
  invalid:'提交标识无效',unavailable:'未取得 Git 检查结果'};
const date=iso=>iso?new Date(iso).toLocaleString('zh-CN'):'日期未记录';
const ref=commit=>commit?`<code title="${escape(commit)}">${escape(commit.slice(0,12))}</code>`:'';
const deliveryRoles={delivery:'交付',original:'原交付',parent:'上一个版本',source:'JavaScript 对照',baseline:'任务基线'};

export function bindProjectEvidence({teacher}) {
  const root=document.querySelector('#project-evidence-root');
  let report,detail,integrity,deliveryPlan,disposed=false,requestSequence=0;
  let initial=new URLSearchParams(location.search).get('event');
  const filters={project:'',kind:'',result:''},selection=new Set();
  const visible=()=>report.events.filter(event=>Object.entries(filters).every(([key,value])=>!value||event[key]===value));
  const title=id=>report.projects.find(item=>item.id===id)?.title||'工程项目';
  const option=(key,value,label)=>`<option value="${escape(value)}" ${filters[key]===value?'selected':''}>${escape(label)}</option>`;
  async function get(query={}) {
    const response=await apiFetch('/api/project-evidence?'+new URLSearchParams(query));
    const value=await response.json();
    if (!response.ok) throw new Error(value.error);
    return value;
  }
  function show() {
    root.innerHTML=`<div class="intro"><div><h1>工程时间线</h1></div></div>
      <section class="panel below-body club-body evidence-panel">
        <h2>工程路线</h2><ul class="learning-list">
          ${report.projects.map(item=>`<li><div><strong>${escape(item.title)}</strong><p>${item.kind==='assessment'&&item.status==='completed'?'已通过':phases[item.status]}
            ${item.commit?' · '+ref(item.commit):''}</p>
            ${item.dueAt&&['scheduled','available'].includes(item.status)?'<p>'+escape(projectDueText(item.dueAt,item.status))+'</p>':
              item.status==='locked'?'<p>'+escape(item.requirement)+'</p>':''}
            ${item.kind==='assessment'&&report.events.some(event=>event.project===item.id)?
              `<button data-assessment-history="${escape(item.id)}">查看历次结果</button>`:''}</div></li>`).join('')}</ul>
        <div class="actions"><button type="button" id="evidence-integrity">核对提交可读性</button>
          <button type="button" id="evidence-refresh">刷新工程记录</button>
          <button type="button" id="evidence-progress">下载工程进度 JSON</button></div>
        <div id="evidence-integrity-result"></div>
      </section>
      <section class="panel below-body club-body evidence-panel">
        <h2>工程记录</h2>
        <div class="actions evidence-filters">
          <label class="field-label">项目<select class="text-field" data-evidence-filter="project">${option('project','','全部项目')}
            ${report.projects.map(item=>option('project',item.id,item.title)).join('')}</select></label>
          <label class="field-label">记录类型<select class="text-field" data-evidence-filter="kind">${option('kind','','全部类型')}
            ${Object.entries(kinds).map(([id,label])=>option('kind',id,label)).join('')}</select></label>
          <label class="field-label">结果<select class="text-field" data-evidence-filter="result">${option('result','','全部结果')}
            ${Object.entries(results).map(([id,label])=>option('result',id,label)).join('')}</select></label>
        </div>
        <p id="project-evidence-status" role="status"></p><ul class="learning-list" id="project-evidence-list"></ul>
        <button id="project-evidence-export" disabled>下载所选记录的匿名摘要</button>
      </section><section id="project-evidence-detail" class="panel below-body club-body evidence-panel" hidden></section>`;
    for (const input of root.querySelectorAll('[data-evidence-filter]')) input.onchange=()=>{
      filters[input.dataset.evidenceFilter]=input.value;showRows();
    };
    root.querySelector('#evidence-integrity').onclick=()=>verify();
    root.querySelector('#evidence-refresh').onclick=()=>load();
    root.querySelector('#evidence-progress').onclick=async()=>{
      try {await downloadProjectProgress();} catch (error) {
        if (!disposed) root.querySelector('#project-evidence-status').textContent=error.message;
      }
    };
    for (const button of root.querySelectorAll('[data-assessment-history]')) button.onclick=()=>{
      Object.assign(filters,{project:button.dataset.assessmentHistory,kind:'assessment',result:''});
      show();
      root.querySelector('[data-evidence-filter="project"]').focus();
    };
    root.querySelector('#project-evidence-export').onclick=download;
    showRows();
    showIntegrity();
    if (detail) showDetail();
  }
  function showRows() {
    const rows=visible(),list=root.querySelector('#project-evidence-list');
    root.querySelector('#project-evidence-status').textContent=rows.length?
      `显示 ${rows.length} / ${report.events.length} 条，已选 ${selection.size} 条。`:'当前筛选没有工程记录。';
    root.querySelector('#project-evidence-export').disabled=!selection.size;
    list.innerHTML=rows.map(event=>`<li><div><strong>${escape(title(event.project))} · ${kinds[event.kind]}</strong>
      <p>${results[event.result]} · ${escape(date(event.at))}${event.commit?' · '+ref(event.commit):''}</p>
      ${event.kind==='coverage'&&event.evaluated?`<p>已识别 ${event.detected} / 已取得结果 ${event.evaluated}</p>`:''}
      <label><input type="checkbox" data-export-event="${escape(event.id)}" ${selection.has(event.id)?'checked':''}> 加入摘要</label></div>
      <button data-event-id="${escape(event.id)}">查看记录</button></li>`).join('');
    for (const input of list.querySelectorAll('[data-export-event]')) input.onchange=()=>{
      const id=input.dataset.exportEvent;
      if (input.checked) selection.add(id);else selection.delete(id);
      root.querySelector('#project-evidence-export').disabled=!selection.size;
      root.querySelector('#project-evidence-status').textContent=`显示 ${rows.length} / ${report.events.length} 条，已选 ${selection.size} 条。`;
    };
    for (const button of list.querySelectorAll('[data-event-id]')) button.onclick=()=>loadDetail(button.dataset.eventId);
  }
  function showIntegrity() {
    const target=root.querySelector('#evidence-integrity-result');
    if (!integrity) return;
    target.innerHTML=integrity.length?`<ul class="learning-list">${integrity.map(row=>`<li><div>
      <strong>${escape(title(row.project))} ${ref(row.commit)}</strong><p>${availability[row.status]}</p></div></li>`).join('')}</ul>`:
      '<p>暂无已登记的 Git 提交。</p>';
  }
  function showDetail(focus=false) {
    const target=root.querySelector('#project-evidence-detail');
    const {event,trace,initial,stats,missing}=detail;
    const params=new URLSearchParams({view:'project-evidence',event:event.id});
    if (teacher) params.set('workspace','teacher');
    if (session.learnerId) params.set('learner',session.learnerId);
    const checks=record=>record?.checks?.length?`<ul>${record.checks.map(check=>
      `<li>${escape(check.title)} · ${checkResults[check.result]}</li>`).join('')}</ul>`:'';
    target.hidden=false;
    target.innerHTML=`<h2 tabindex="-1">${escape(title(event.project))} · ${kinds[event.kind]}</h2>
      <p>${results[event.result]} · ${escape(date(event.at))}${event.commit?' · '+ref(event.commit):''}</p>
      ${event.sourceCommit?`<p>JavaScript 对照提交 ${ref(event.sourceCommit)}</p>`:''}
      ${event.kind==='coverage'&&Number.isInteger(event.version)?`<p>反例版本 ${event.version}</p>`:''}
      ${event.kind==='revision'?`<dl class="evidence-comparison">
        <div><dt>原交付</dt><dd>${ref(event.original)} · ${escape(date(initial?.at))}${checks(initial)}</dd></div>
        <div><dt>本次修订</dt><dd>${ref(event.commit)} · ${escape(date(event.at))}${checks(event)}</dd></div>
      </dl>${event.parent?`<p>上一个版本 ${ref(event.parent)}</p>`:''}`:''}
      ${missing?'<p role="status">登记的 Git 提交无法读取。历史学习记录仍可回看。</p>':''}
      ${stats!==null&&stats!==undefined?`<details open><summary>${event.kind==='revision'?'与原交付相比的 Git 文件变化':'该提交的 Git 文件变化'}</summary>
        ${stats?`<pre class="terminal">${escape(stats)}</pre>`:'<p>没有文件差异。</p>'}</details>`:''}
      ${event.kind==='revision'?'':checks(event)}
      ${trace?`<p>初始库存 <code>${escape(JSON.stringify(trace.scenario.initial))}</code></p>
        <ol class="port-trace">${trace.scenario.steps.map((step,index)=>`<li><code>${escape(step.method+' '+step.path)}</code>
          ${['js','python'].map((key,i)=>`<p>${i?'Python':'JavaScript'} 响应 ${escape(trace[key]?.[index]?
            JSON.stringify(trace[key][index]):'未取得响应')}</p>`).join('')}</li>`).join('')}</ol>
        ${!teacher?`<a href="/?view=inventory-port&run=${encodeURIComponent(event.runId)}#port-debug">在工作台中逐步回放</a>`:''}`:''}
      ${!teacher&&event.project==='inventory-retest'&&event.commit?
        `<a href="/?view=inventory-retest&commit=${encodeURIComponent(event.commit)}#inventory-delivery-review">打开对应提交审阅</a>`:''}
      ${!teacher&&event.commit&&['delivery','revision'].includes(event.kind)?`<section class="port-replay">
        <h3>离线交付包</h3>
        <button type="button" data-delivery-preview>预检提交与打包范围</button><p data-delivery-status role="status"></p>
        ${deliveryPlan?.delivery.id===event.id?`
          <ul>${deliveryPlan.refs.map(entry=>`<li>${deliveryRoles[entry.role]} · ${ref(entry.commit||entry.ref)} ·
            ${availability[entry.status]}</li>`).join('')}</ul>
          <p>交付包含所列提交及其 Git 历史、验收摘要和校验清单。</p>
          ${deliveryPlan.ready?'<button type="button" data-delivery-download>下载离线交付包 JSON</button>':''}`:''}
      </section>`:''}
      <div class="actions"><a href="/?${escape(params.toString())}">此记录的链接</a><button type="button" id="close-evidence-detail">关闭记录</button></div>`;
    target.querySelector('#close-evidence-detail').onclick=()=>{
      target.hidden=true;detail=null;
      root.querySelector('[data-event-id="'+CSS.escape(event.id)+'"]')?.focus();
    };
    const preview=target.querySelector('[data-delivery-preview]');
    if (preview) preview.onclick=async()=>{
      const status=target.querySelector('[data-delivery-status]');
      preview.disabled=true;status.textContent='正在读取 Git 对象…';
      try {
        const result=await get({delivery:event.id});
        if (disposed||detail?.event.id!==event.id) return;
        deliveryPlan=result;showDetail();
        (target.querySelector('[data-delivery-download]')||target.querySelector('[data-delivery-preview]'))?.focus();
      } catch(error) {if (status.isConnected) status.textContent=error.message;}
      finally {preview.disabled=false;}
    };
    const downloadButton=target.querySelector('[data-delivery-download]');
    if (downloadButton) downloadButton.onclick=()=>downloadDelivery(event.id,downloadButton);
    if(focus) target.querySelector('h2').focus();
  }
  async function downloadDelivery(id,button) {
    const status=root.querySelector('[data-delivery-status]');
    button.disabled=true;status.textContent='正在打包并核对 Git 对象…';
    try {
      const response=await apiFetch('/api/project-delivery',{method:'POST',
        headers:{'content-type':'application/json'},body:JSON.stringify({deliveryId:id})});
      if (!response.ok) throw new Error((await response.json()).error);
      const blob=await response.blob();
      if (disposed||detail?.event.id!==id) return;
      const url=URL.createObjectURL(blob);
      const link=document.createElement('a');
      link.href=url;link.download='devlabs-project-delivery.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      status.textContent='交付包已下载。';
    } catch(error) {if (status.isConnected) status.textContent=error.message;}
    finally {button.disabled=false;}
  }
  async function loadDetail(id) {
    const sequence=++requestSequence;
    const status=root.querySelector('#project-evidence-status');
    status.textContent='正在读取对应记录…';
    try {
      const result=await get({event:id});
      if(disposed||sequence!==requestSequence)return;
      detail=result;showRows();showDetail(true);
    } catch(error) {
      if(!disposed&&sequence===requestSequence)status.textContent=error.message;
    }
  }
  async function verify() {
    const button=root.querySelector('#evidence-integrity');
    const target=root.querySelector('#evidence-integrity-result');
    button.disabled=true;target.textContent='正在检查已登记的 Git 提交…';
    try {
      const {commits}=await get({verify:'1'});
      if(!disposed){integrity=commits;showIntegrity();}
    } catch(error) {if(!disposed)target.textContent=error.message;}
    finally {button.disabled=false;}
  }
  function download() {
    const rows=report.events.filter(event=>selection.has(event.id)).reverse();
    const text=['# DevLabs 工程摘要','','| 顺序 | 项目 | 记录 | 结果 |','| --- | --- | --- | --- |',
      ...rows.map((event,index)=>`| ${index+1} | ${title(event.project)} | ${kinds[event.kind]} | ${results[event.result]} |`)].join('\n')+'\n';
    const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=url;link.download='devlabs-engineering-summary.md';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function load() {
    const sequence=++requestSequence;
    try {
      const result=await get();
      if(disposed||sequence!==requestSequence)return;
      report=result;integrity=null;
      const ids=new Set(report.events.map(event=>event.id));
      for (const id of selection) if (!ids.has(id)) selection.delete(id);
      if (detail&&!ids.has(detail.event.id)) detail=null;
      show();
      if(initial){const id=initial;initial=null;await loadDetail(id);}
    } catch(error) {
      if(disposed||sequence!==requestSequence)return;
      if (report) root.querySelector('#project-evidence-status').textContent=error.message;
      else {
        root.innerHTML=`<p role="alert">${escape(error.message)}</p><button>重试</button>`;
        root.querySelector('button').onclick=load;
      }
    }
  }
  load();
  return {dispose(){disposed=true;requestSequence++;}};
}
