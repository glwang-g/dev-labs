import {apiFetch,session} from './account-api.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({
 '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const categories={training:'训练',diagnostic:'入口诊断','teacher-practice':'教师指定补练',
 'retention-practice':'复测后匹配补练',assessment:'资格考核',retention:'延迟复测',unknown:'类型未记录'};
const statuses={passed:'通过',failed:'未通过',unassessed:'待核对','review-passed':'人工确认通过',unknown:'结果未记录'};
const reviews={confirmed:'确认通过','needs-practice':'建议补练'};
const filterKeys=['unit','category','status','from','to'];
const text=value=>typeof value==='string'?value:JSON.stringify(value,null,2);
const date=value=>value?new Date(value).toLocaleString('zh-CN'):'日期未记录';
const count=value=>value?value.passed+' / '+value.total:'未记录';
const options=(items,placeholder)=>'<option value="">'+placeholder+'</option>'+
 Object.entries(items).map(([id,label])=>`<option value="${esc(id)}">${esc(label)}</option>`).join('');

async function loadJournal(query) {
 const response=await apiFetch('/api/route-journal?'+query);
 const data=await response.json();
 if(!response.ok)throw new Error(data.error);
 return data;
}

function localDay(value,exclusive=false){
 const parsed=new Date(value+'T00:00:00');
 if(!Number.isFinite(parsed.valueOf()))throw new Error('请选择有效的查询日期。');
 if(exclusive)parsed.setDate(parsed.getDate()+1);
 return parsed.toISOString();
}

export function bindRouteJournal(root,{teacher=false}={}) {
 const initial=new URLSearchParams(location.search);
 const filters=new URLSearchParams(filterKeys.flatMap(key=>initial.has(key)?[[key,initial.get(key)]]:[]));
 const selected=new Set();
 let disposed=false,listSequence=0,detailSequence=0,units={},cursors=[null],nextCursor=null,opened=initial.get('record');
 root.innerHTML=`<h2>S0–S2 学习证据</h2>
  <form data-journal-form class="actions">
   <label class="field-label">能力单元<select class="text-field" name="unit">${options({},'全部单元')}</select></label>
   <label class="field-label">记录类型<select class="text-field" name="category">${options(categories,'全部类型')}</select></label>
   <label class="field-label">结果<select class="text-field" name="status">${options(statuses,'全部结果')}</select></label>
   <label class="field-label">起始日期<input class="text-field" name="from" type="date"></label>
   <label class="field-label">截止日期<input class="text-field" name="to" type="date"></label>
   <button>查找</button><button type="button" data-journal-reset>清除筛选</button>
  </form>
  <div class="actions"><button type="button" data-journal-share>复制当前链接</button>
    <button type="button" data-journal-compare disabled>比较两条记录</button>
    <button type="button" data-journal-export disabled>下载所选记录摘要</button></div>
  <p data-journal-exam class="muted" hidden></p>
  <p data-journal-status role="status"></p><input class="text-field" data-journal-copy aria-label="当前记录链接" readonly hidden>
  <ul class="learning-list" data-journal-rows></ul>
  <div class="actions"><button type="button" data-journal-previous disabled>上一页</button>
    <button type="button" data-journal-next disabled>下一页</button></div>
  <section data-journal-detail class="journal-detail" hidden></section>`;
 const form=root.querySelector('[data-journal-form]');
 const rows=root.querySelector('[data-journal-rows]');
 const status=root.querySelector('[data-journal-status]');
 const examStatus=root.querySelector('[data-journal-exam]');
 const detail=root.querySelector('[data-journal-detail]');
 const previous=root.querySelector('[data-journal-previous]');
 const next=root.querySelector('[data-journal-next]');
 const compare=root.querySelector('[data-journal-compare]');
 const exportButton=root.querySelector('[data-journal-export]');
 const copyField=root.querySelector('[data-journal-copy]');
 const heading=entry=>units[entry.unitId]||'能力单元未记录';
 const statusLabel=value=>statuses[value]||statuses.unknown;

 function link() {
  const query=new URLSearchParams({view:'evidence'});
  if(teacher)query.set('workspace','teacher');
  if(session.learnerId)query.set('learner',session.learnerId);
  for(const [key,value] of filters)if(value)query.set(key,value);
  if(opened)query.set('record',opened);
  return new URL('/?'+query,location.origin);
 }
 function updateUrl(){history.replaceState(null,'',link());}
 function fill() {
  for(const key of filterKeys)form.elements[key].value=filters.get(key)||'';
 }
 function updateSelection() {
  compare.disabled=selected.size!==2;
  exportButton.disabled=!selected.size;
 }
 function showRows(data) {
  rows.innerHTML=data.entries.map(entry=>`<li><div>
    <strong>${esc(heading(entry))} · ${esc(categories[entry.category])}</strong>
    <p>${entry.concept?esc(entry.concept)+' · ':''}${esc(statusLabel(entry.status))} · ${esc(date(entry.at))}</p>
    <label><input type="checkbox" data-journal-select="${esc(entry.id)}" ${selected.has(entry.id)?'checked':''}> 选择记录</label>
    </div><button type="button" data-journal-record="${esc(entry.id)}">查看记录</button></li>`).join('');
  status.textContent=data.total?`共 ${data.total} 条 · 第 ${cursors.length} 页`:'没有符合条件的学习记录。';
  for(const control of rows.querySelectorAll('[data-journal-select]'))control.onchange=()=>{
   if(control.checked&&selected.size>=30){control.checked=false;status.textContent='最多可选择 30 条记录。';return;}
   if(control.checked)selected.add(control.dataset.journalSelect);
   else selected.delete(control.dataset.journalSelect);
   updateSelection();
  };
  for(const button of rows.querySelectorAll('[data-journal-record]'))button.onclick=()=>loadDetail(button.dataset.journalRecord);
 }
 async function page(stack) {
  const seq=++listSequence;
  previous.disabled=next.disabled=true;
  status.textContent='正在读取学习证据…';
  try {
   const query=new URLSearchParams();
   for(const key of ['unit','category','status'])if(filters.has(key))query.set(key,filters.get(key));
   if(filters.has('from'))query.set('from',localDay(filters.get('from')));
   if(filters.has('to'))query.set('until',localDay(filters.get('to'),true));
   if(stack.at(-1))query.set('cursor',stack.at(-1));
   const data=await loadJournal(query);
   if(disposed||seq!==listSequence)return false;
   units=Object.fromEntries(data.units.map(item=>[item.id,item.stage+' · '+item.title]));
   if(form.elements.unit.options.length===1){
    form.elements.unit.innerHTML=options(units,'全部单元');
    form.elements.unit.value=filters.get('unit')||'';
   }
   cursors=stack;
   nextCursor=data.nextCursor;
   examStatus.hidden=!data.active;
   if(data.active)examStatus.textContent=(data.active.paused?'考核已暂停':'考核进行中')+
    (data.active.total==null?'':` · 已作答 ${data.active.index} / ${data.active.total} 题`);
   showRows(data);
   return true;
  } catch(error) {
   if(!disposed&&seq===listSequence)status.textContent=error.message;
   return false;
  } finally {
   if(!disposed&&seq===listSequence){previous.disabled=cursors.length===1;next.disabled=!nextCursor;}
  }
 }
 function verdict(entry,review) {
  return `<p>自动验收 · ${esc(statusLabel(entry.originalStatus))} · 检查 ${esc(count(entry.checks))}</p>
   ${entry.reviewOutcome?`<p>人工核对 · ${esc(reviews[entry.reviewOutcome])}${review?.at?' · '+esc(date(review.at)):''}</p>`:''}
   ${review?.note?`<p>${esc(review.note)}</p>`:''}`;
 }
 function recordMarkup(record,compact=false) {
  const {entry,brief,checks}=record;
  return `<article><h3>${esc(heading(entry))} · ${esc(categories[entry.category])}</h3>
   <p>${esc(entry.concept||'题目主题未记录')} · ${esc(date(entry.at))}</p>${brief?`<p>${esc(brief)}</p>`:''}
   ${verdict(entry,record.review)}
   ${!compact&&record.options?.length?`<ol start="0">${record.options.map(item=>`<li>${esc(item)}</li>`).join('')}</ol>`:''}
   ${!compact&&record.answer!==null?`<p>保存的答案</p><pre class="terminal">${esc(text(record.answer))}</pre>`:''}
   ${!compact&&record.code!==null?`<details><summary>${record.kind==='predict'?'题目程序':'保存的代码'}</summary>
    <pre class="terminal">${esc(record.code)}</pre></details>`:''}
   ${!compact&&record.projectSnapshot?`<details><summary>工程文件快照</summary>${Object.entries(record.projectSnapshot)
    .map(([name,code])=>`<p>${esc(name)}</p><pre class="terminal">${esc(code)}</pre>`).join('')}</details>`:''}
   ${!compact&&record.output!==null?`<p>实际输出 <code>${esc(text(record.output))}</code></p>`:''}
   ${!compact&&record.error?`<p>${esc(record.diagnostic?.title||record.error)}</p>`:''}
   ${checks?.length?`<details open><summary>保存的检查（${checks.length} 项）</summary><ul>${checks.map(
    check=>`<li>${esc(check.name||'未命名检查')} · ${check.status==='unassessed'?'待核对':check.passed?'通过':'未通过'}
     ${!compact?`<pre class="terminal">${esc(text({输入:check.input,预期:check.expected,实际:check.actual,说明:check.detail||check.error}))}</pre>`:''}</li>`
   ).join('')}</ul></details>`:'<p>暂无逐项检查。</p>'}</article>`;
 }
 function showDetail(records) {
  const comparing=records.length===2;
  const names=records.map(record=>new Set(record.checks?.map(check=>check.name).filter(Boolean)));
  const shared=comparing?[...names[0]].filter(name=>names[1].has(name)).length:0;
  detail.hidden=false;
  detail.innerHTML=`<h2 tabindex="-1">${comparing?'比较学习记录':'学习记录详情'}</h2>
   ${comparing&&records.every(record=>record.checks)?`<p>同名检查 ${shared} 项 · 仅第一条 ${names[0].size-shared} 项 · 仅第二条 ${names[1].size-shared} 项</p>`:''}
   <div class="${comparing?'journal-comparison':''}">${records.map(record=>recordMarkup(record,comparing)).join('')}</div>
   <button type="button" data-journal-close>关闭</button>`;
  detail.querySelector('[data-journal-close]').onclick=()=>{
   const id=opened;
   detailSequence++;detail.hidden=true;opened=null;updateUrl();
   if(id)rows.querySelector('[data-journal-record="'+CSS.escape(id)+'"]')?.focus();
   else compare.focus();
  };
  detail.querySelector('h2').focus();
 }
 async function loadDetail(id) {
  const seq=++detailSequence;
  try {
   const {record}=await loadJournal(new URLSearchParams({record:id}));
   if(disposed||seq!==detailSequence)return;
   opened=id;updateUrl();showDetail([record]);
  } catch(error) {if(!disposed&&seq===detailSequence)status.textContent=error.message;}
 }
 form.onsubmit=event=>{
  event.preventDefault();
  const data=new FormData(form);
  for(const key of filterKeys){
   const value=data.get(key);
   if(value)filters.set(key,value);else filters.delete(key);
  }
  updateUrl();page([null]);
 };
 root.querySelector('[data-journal-reset]').onclick=()=>{
  for(const key of filterKeys)filters.delete(key);
  fill();updateUrl();page([null]);
 };
 previous.onclick=()=>page(cursors.slice(0,-1));
 next.onclick=()=>{if(nextCursor)page([...cursors,nextCursor]);};
 root.querySelector('[data-journal-share]').onclick=async()=>{
  const value=link().href;
  try {await navigator.clipboard.writeText(value);status.textContent='链接已复制。';}
  catch {copyField.hidden=false;copyField.value=value;copyField.focus();copyField.select();}
 };
 compare.onclick=async()=>{
  const seq=++detailSequence;
  try {
   const query=new URLSearchParams([...selected].map(id=>['compare',id]));
   const {records}=await loadJournal(query);
   if(disposed||seq!==detailSequence)return;
   opened=null;updateUrl();showDetail(records);
  } catch(error) {if(!disposed&&seq===detailSequence)status.textContent=error.message;}
 };
 exportButton.onclick=async()=>{
  try {
   const data=await loadJournal(new URLSearchParams([...selected].map(id=>['export',id])));
   if(disposed)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));
   const anchor=document.createElement('a');
   anchor.href=url;anchor.download='devlabs-route-journal-summary.json';anchor.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  } catch(error) {if(!disposed)status.textContent=error.message;}
 };
 fill();
 page(cursors).then(()=>{if(opened&&!disposed)loadDetail(opened);});
 return {beforeLeave(){},dispose(){disposed=true;listSequence++;detailSequence++;}};
}
