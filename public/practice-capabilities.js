const stages={training:'训练验证',assessment:'独立验收',retention:'延迟复测'};
const outcomes={passed:'通过',failed:'未通过',unknown:'未知'};
const retestLabels={observed:'同版本复测含相关规则通过',unobserved:'同版本复测未记录相关规则',
 failed:'同版本复测未通过',available:'可以复测',scheduled:'等待复测开放',unknown:'复测时间未知'};

export function practiceCapabilitiesMarkup(){
 return `<section class="panel below-body teaching-section club-body" id="todo-practice-capabilities">
  <h2>工程能力证据图</h2>
  <div class="actions">
   <label class="field-label">验证阶段<select class="text-field" data-capability-stage>
    <option value="all">全部阶段</option><option value="training">训练验证</option>
    <option value="assessment">独立验收</option><option value="retention">延迟复测</option>
   </select></label>
   <label class="field-label">显示范围<select class="text-field" data-capability-filter>
    <option value="all">全部能力</option><option value="failed">有未通过的规则</option>
    <option value="regressed">曾通过后未通过</option><option value="retest">有待跟进的复测</option>
   </select></label>
   <button data-capability-export disabled>下载证据摘要 JSON</button>
  </div>
  <p data-capability-status role="status">正在读取工程能力证据…</p>
  <div data-capability-list></div>
 </section>`;
}

export function bindPracticeCapabilities(section,{request,escape:esc,download,openRun}){
 const stage=section.querySelector('[data-capability-stage]');
 const filter=section.querySelector('[data-capability-filter]');
 const status=section.querySelector('[data-capability-status]');
 const list=section.querySelector('[data-capability-list]');
 const exportButton=section.querySelector('[data-capability-export]');
 let report,version=0;
 const action=(id,label)=>`<button data-capability-run="${esc(id)}">${esc(label)}</button>`;

 function render(){
  if(!report)return;
  const tracks=new Map(report.tracks.map(item=>[item.id,item.title]));
  const phaseNames=stage.value==='all'?Object.keys(stages):[stage.value];
  const selected=report.capabilities.filter(capability=>{
   const phases=phaseNames.map(key=>capability.phases[key]);
   if(filter.value==='failed')return phases.some(item=>item.failed>0);
   if(filter.value==='regressed')return phases.some(item=>item.evidence.some(check=>check.previousPassingRunId));
   if(filter.value==='retest')return capability.retention.some(item=>['available','scheduled','failed'].includes(item.status));
   return true;
  });
  status.textContent='显示 '+selected.length+' 项能力。'+(report.unavailable.length?
   ' 暂时无法读取 '+report.unavailable.map(id=>tracks.get(id)).join('、')+'。':'')+
   (report.incomplete?.length?' 部分能力证据来自不完整的验收档案。':'');
  list.innerHTML=selected.map(({title,phases,unreadableTracks,retention})=>`<details class="capability-evidence">
   <summary>${esc(title)}</summary>
   ${unreadableTracks.length?`<p>部分证据暂不可读取。</p>`:''}
   ${phaseNames.map(key=>{
    const phase=phases[key];
    const summary=phase.observed?`${phase.observed} 项已观察 · ${phase.passed} 通过 · ${phase.failed} 未通过`:
     unreadableTracks.length?'已读取的记录暂无规则证据':'暂无规则证据';
    const missing=phase.missingDetail?` · ${phase.missingDetail} 次验收缺少检查明细`:'';
    const interrupted=phase.interrupted?` · ${phase.interrupted} 次运行未完成`:'';
    return `<h3>${esc(stages[key])}</h3><p>${esc(summary+missing+interrupted)}</p>
    ${phase.observed?`<ul class="learning-list">${phase.evidence.map(item=>`<li><div>
     <p><code>${esc(item.rule)}</code> · ${esc(outcomes[item.status])}${item.previousPassingRunId?' · 曾通过后未通过':''}</p>
     <p class="muted">${esc(tracks.get(item.track))} · 整次验收${esc(outcomes[item.runStatus])}</p></div>
     <div class="actions">${action(item.runId,key==='training'&&item.status==='failed'?'查看训练记录和补练':'查看验收记录')}
      ${item.previousPassingRunId?action(item.previousPassingRunId,'查看此前通过记录'):''}</div></li>`).join('')}</ul>`:''}`;
   }).join('')}
   ${(stage.value==='all'||stage.value==='retention'||filter.value==='retest')&&retention.length?
    `<h3>复测跟进</h3><ul class="learning-list">${retention.map(item=>`<li><div>
     <p>${esc(tracks.get(item.track))} · ${esc(retestLabels[item.status])}</p>
     ${item.dueAt&&item.status==='scheduled'?`<p class="muted">${esc(new Date(item.dueAt).toLocaleString('zh-CN'))}</p>`:''}</div>
     <div class="actions">${action(item.assessmentId,'查看独立验收')}
      ${item.retentionId?action(item.retentionId,'查看复测记录'):''}</div></li>`).join('')}</ul>`:''}
   </details>`).join('');
  list.querySelectorAll('[data-capability-run]').forEach(button=>{
   button.onclick=()=>openRun(button.dataset.capabilityRun);
  });
 }

 async function refresh(){
  const requestVersion=++version;
  try{
   const snapshot=await request('/api/practice-capabilities');
   if(!section.isConnected||requestVersion!==version)return;
   report=snapshot;
   exportButton.disabled=false;
   render();
  }catch(error){if(section.isConnected&&requestVersion===version)status.textContent=error.message;}
 }
 stage.onchange=render;
 filter.onchange=render;
 exportButton.onclick=()=>{if(report)download(report,'devlabs-engineering-capabilities.json');};
 refresh();
 return refresh;
}
