const modeLabels={training:'训练验证',assessment:'独立验收',retention:'延迟复测'};
const statusLabels={passed:'通过',failed:'未通过',interrupted:'运行未完成',unknown:'未知'};
const differenceLabels={improved:'由未通过转为通过',regressed:'由通过转为未通过',added:'本次新增检查',
 'not-checked':'本次未检查',unchanged:'结果相同'};
const dateLabel=value=>new Date(value).toLocaleString('zh-CN');
const receiptIssueLabels={'invalid-json':'JSON 格式损坏','invalid-receipt':'回执字段不一致','not-regular':'回执位置不是普通文件',
 'too-large':'回执超出读取上限',unreadable:'回执暂不可读'};
export const practiceReceiptIssueText=code=>receiptIssueLabels[code]??'回执暂不可读';
const environmentFields={node:'Node.js',git:'Git',ruleset:'验收规则'};
const environmentStatuses={same:'相同',changed:'已变化',unrecorded:'缺少版本记录'};
const environmentValue=(field,value)=>value?(field==='ruleset'?value.slice(0,12):value):'未记录';
export function practiceEnvironmentText(environment){
 if(!environment)return '这次验收未记录运行环境。';
 return Object.entries(environmentFields).map(([field,label])=>label+' '+environmentValue(field,environment[field])).join(' · ');
}
export function practiceEnvironmentChangeText({field,before,after,status}){
 return environmentFields[field]+' · '+environmentStatuses[status]+'（'+
  environmentValue(field,before)+' → '+environmentValue(field,after)+'）';
}
const runtimeLabels={
 'rust-toolchain-unavailable':'需要 Rust 和 Cargo 1.85 或以上版本。',
 'rust-build-interrupted':'Rust 编译未完成，可以重试。',
 'rust-build-failed':'Rust 编译失败，请在 Lab 目录运行 Cargo 查看编译诊断。',
 'submission-syntax':'提交的代码存在语法错误。',
 'service-start-timeout':'本机服务未在时限内发出启动回执，可以重试。',
 'service-start-exit':'本机服务在启动完成前退出，可以重试。',
 'service-ready-invalid':'本机服务的启动回执无效，可以重试。',
 'http-timeout':'本机请求超时，可以重试。',
 'http-unavailable':'未取得本机服务响应，可以重试。',
 'http-invalid-json':'服务响应不符合 JSON 契约。'
};
export const practiceRuntimeText=diagnostic=>Object.hasOwn(runtimeLabels,diagnostic?.reason)?
 runtimeLabels[diagnostic.reason]:'';

export function practiceRunMarkup(){
 return `<section id="todo-practice-runs" class="panel below-body teaching-section club-body">
   <h2>工程验收记录</h2>
   <form class="actions">
    <label class="field-label">练习<select class="text-field" name="track"><option value="">全部练习</option></select></label>
    <label class="field-label">Lab<select class="text-field" name="lab"><option value="">全部 Lab</option></select></label>
    <label class="field-label">类型<select class="text-field" name="mode">
     <option value="">全部类型</option><option value="training">训练验证</option><option value="assessment">独立验收</option><option value="retention">延迟复测</option>
    </select></label>
    <label class="field-label">结果<select class="text-field" name="status">
     <option value="">全部结果</option><option value="passed">通过</option><option value="failed">未通过</option>
     <option value="interrupted">运行未完成</option><option value="unknown">未知</option>
    </select></label>
    <label class="field-label">开始日期<input class="text-field" name="from" type="date"></label>
    <label class="field-label">结束日期<input class="text-field" name="until" type="date"></label>
    <button type="submit">查询验收记录</button>
   </form>
   <p role="status" data-run-status>正在读取验收记录…</p>
   <div data-run-integrity></div>
   <ul class="learning-list" data-run-list></ul>
   <div class="actions">
    <button data-run-more hidden>加载更多记录</button>
    <button data-run-compare disabled>对照所选记录</button>
    <button data-run-export disabled>下载所选记录 JSON</button>
   </div>
   <div data-run-detail></div>
  </section>`;
}

export function bindPracticeRunJournal(section,{request,escape:esc,download,openDelivery}){
 const form=section.querySelector('form');
 const status=section.querySelector('[data-run-status]');
 const list=section.querySelector('[data-run-list]');
 const integrity=section.querySelector('[data-run-integrity]');
 const more=section.querySelector('[data-run-more]');
 const compare=section.querySelector('[data-run-compare]');
 const exportButton=section.querySelector('[data-run-export]');
 const detail=section.querySelector('[data-run-detail]');
 const tracks=form.elements.namedItem('track');
 const labs=form.elements.namedItem('lab');
 const selected=new Map();
 const endpoint='/api/practice-runs?';
 const get=params=>request(endpoint+new URLSearchParams(params));
 let entries=[],catalog=[],cursor=null,filters,searchVersion=0,detailVersion=0;
 const appendOption=(select,value,label)=>select.append(new Option(label,value));

 function refreshLabs(){
  const previous=labs.value;
  labs.replaceChildren(new Option('全部 Lab',''));
  const applicable=catalog.find(track=>track.id===tracks.value)?.labs??[];
  for(const lab of applicable)appendOption(labs,lab.id,lab.title);
  if(applicable.some(lab=>lab.id===previous))labs.value=previous;
 }
 tracks.onchange=refreshLabs;

 function reconcileSelection(){
  const [first,second]=selected.values();
  const compatible=Boolean(second&&first.lab&&first.track===second.track&&first.mode===second.mode&&first.lab===second.lab&&
   first.status!=='interrupted'&&second.status!=='interrupted');
  compare.disabled=!compatible;
  exportButton.disabled=!selected.size;
  for(const checkbox of list.querySelectorAll('input')){
   checkbox.disabled=selected.size===2&&!selected.has(checkbox.value);
  }
 }

 function renderList(){
  list.innerHTML=entries.map((entry,index)=>`<li><div>
   <label><input type="checkbox" value="${esc(entry.id)}"${selected.has(entry.id)?' checked':''}>
   <strong>${esc(entry.labTitle??entry.title)} · ${esc(modeLabels[entry.mode])}</strong></label>
   <p>${esc(entry.title)} · ${esc(dateLabel(entry.at))} · ${esc(statusLabels[entry.status])}${entry.total?` · ${entry.passed}/${entry.total}`:''}</p></div>
   <button data-run-index="${index}">查看验收</button></li>`).join('');
  list.querySelectorAll('li').forEach((item,index)=>{
   const entry=entries[index];
   const checkbox=item.querySelector('input');
   checkbox.onchange=()=>{
    if(checkbox.checked)selected.set(entry.id,entry);
    else selected.delete(entry.id);
    reconcileSelection();
   };
   item.querySelector('button').onclick=()=>show(entry.id);
  });
  reconcileSelection();
 }

 async function show(id){
  const version=++detailVersion;
  detail.textContent='正在读取验收详情…';
  try{
   const {entry,remedies}=await get({record:id});
   if(!section.isConnected||version!==detailVersion)return;
   const commit=entry.commit?`<p>${entry.committed?'已保存提交':'验证时的基准提交 · 草稿另行记录'} <code>${esc(entry.commit)}</code></p>`:'';
   detail.innerHTML=`<h3>${esc(entry.labTitle??entry.title)} · ${esc(modeLabels[entry.mode])}</h3>
    <p>${esc(statusLabels[entry.status])} · ${esc(dateLabel(entry.at))}</p>${commit}
    <p>${esc(practiceEnvironmentText(entry.environment))}</p>
    ${entry.baselineCommit?`<p>JavaScript 对照提交 <code>${esc(entry.baselineCommit)}</code></p>`:''}
    ${entry.toolchain?`<p>Rust ${esc(entry.toolchain.rustc??'未取得')} · Cargo ${esc(entry.toolchain.cargo??'未取得')}</p>`:''}
    ${entry.diagnostic?`<p>${esc(practiceRuntimeText(entry.diagnostic))}</p>`:''}
    ${entry.checks.length?`<ul>${entry.checks.map(check=>`<li><code>${esc(check.rule)}</code> · ${esc(statusLabels[check.status])}</li>`).join('')}</ul>`:'<p>这条记录没有检查明细。</p>'}
    ${remedies.length?`<h4>匹配补练</h4><ul>${remedies.map(item=>`<li>${esc(item.task)}${item.success?' '+esc(item.success):''}</li>`).join('')}</ul>`:''}
    ${entry.deliveryId?'<button data-run-delivery>查看绑定的 Git 交付</button>':''}`;
   const delivery=detail.querySelector('[data-run-delivery]');
   if(delivery)delivery.onclick=()=>openDelivery(entry.deliveryId,entry.track);
  }catch(error){if(section.isConnected&&version===detailVersion)detail.textContent=error.message;}
 }

 compare.onclick=async()=>{
  const version=++detailVersion;
  detail.textContent='正在对照验收记录…';
  const ids=[...selected.values()].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).map(item=>['compare',item.id]);
  try{
   const result=await get(ids);
   if(!section.isConnected||version!==detailVersion)return;
   const {before,after,changes,environmentChanges}=result;
   detail.innerHTML=`<h3>规则结果对照</h3><p>${esc(dateLabel(before.at))} 至 ${esc(dateLabel(after.at))}</p>
    ${changes.length?`<ul>${changes.map(change=>`<li><code>${esc(change.rule)}</code> · ${esc(differenceLabels[change.change])}</li>`).join('')}</ul>`:'<p>所选记录没有可对照的检查明细。</p>'}
    <h4>运行环境</h4><ul>${environmentChanges.map(change=>`<li>${esc(practiceEnvironmentChangeText(change))}</li>`).join('')}</ul>
    <button data-run-compare-export>下载对照 JSON</button>`;
   detail.querySelector('[data-run-compare-export]').onclick=()=>download(result,'devlabs-engineering-run-comparison.json');
  }catch(error){if(section.isConnected&&version===detailVersion)detail.textContent=error.message;}
 };

 exportButton.onclick=async()=>{
  try{
   const result=await get([...selected.keys()].map(id=>['export',id]));
   if(section.isConnected)download(result,'devlabs-engineering-runs.json');
  }catch(error){if(section.isConnected)status.textContent=error.message;}
 };

 async function search(append=false){
  const version=++searchVersion;
  if(!append){
   ++detailVersion;
   detail.replaceChildren();
   selected.clear();
   filters=new URLSearchParams();
   for(const [name,value] of new FormData(form)){
    if(!value)continue;
    if(name==='from'||name==='until'){
     const date=new Date(value+'T00:00:00');
     if(name==='until')date.setDate(date.getDate()+1);
     filters.set(name,date.toISOString());
    }else filters.set(name,value);
   }
  }
  more.disabled=true;
  status.textContent='正在读取验收记录…';
  try{
   const params=new URLSearchParams(filters);
   if(append&&cursor)params.set('cursor',cursor);
   const result=await get(params);
   if(!section.isConnected||version!==searchVersion)return;
   if(!catalog.length){
    catalog=result.tracks;
    for(const track of catalog)appendOption(tracks,track.id,track.title);
    refreshLabs();
   }
   entries=append?[...entries,...result.entries]:result.entries;
   cursor=result.nextCursor;
   more.hidden=!cursor;
   status.textContent='共 '+result.total+' 条记录。'+(result.unavailable.length?' 部分练习记录暂时无法读取。':'');
   const issues=result.issues??[];
   integrity.innerHTML=issues.length?`<details><summary>${issues.length} 份回执不可读取</summary>
    <ul>${issues.map(item=>`<li>${esc(catalog.find(track=>track.id===item.track)?.title??item.track)} ·
     <code>${esc(item.id)}</code> · ${esc(practiceReceiptIssueText(item.status))}</li>`).join('')}</ul>
    <button data-run-integrity-export>下载档案完整性摘要</button></details>`:'';
   const integrityExport=integrity.querySelector('[data-run-integrity-export]');
   if(integrityExport)integrityExport.onclick=()=>download({format:'devlabs-engineering-receipt-integrity-1',issues,
    unavailable:result.unavailable},'devlabs-engineering-receipt-integrity.json');
   renderList();
  }catch(error){if(section.isConnected&&version===searchVersion)status.textContent=error.message;}
  finally{if(version===searchVersion)more.disabled=false;}
 }
 form.onsubmit=event=>{event.preventDefault();search();};
 more.onclick=()=>search(true);
 search();
 return {refresh:search,show};
}
