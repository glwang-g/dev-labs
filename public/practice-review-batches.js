export function practiceReviewBatchMarkup(){
 return `<div data-review-batches>
  <h3>交付批次复验</h3>
  <div class="actions">
   <button data-review-batch-create disabled>为所选交付创建批次</button>
   <label class="field-label">已保存的批次<select class="text-field" data-review-batch-picker></select></label>
  </div>
  <p data-review-batch-status role="status"></p><div data-review-batch-detail></div>
 </div>`;
}

export function bindPracticeReviewBatches(section,{request,escape:esc,download,showDelivery}){
 const endpoint='/api/practice-review-batches';
 const selected=new Set();
 const picker=section.querySelector('[data-review-batch-picker]');
 const status=section.querySelector('[data-review-batch-status]');
 const detail=section.querySelector('[data-review-batch-detail]');
 const create=section.querySelector('[data-review-batch-create]');
 const labels={passed:'通过',failed:'未通过',unavailable:'未取得完整结果'};
 let reportVersion=0,running=false;
 function syncSelection(){
  create.disabled=running||!selected.size;
 }
 function render(batch){
  const {totals,items}=batch;
  detail.innerHTML=`<p>通过 ${totals.passed} · 未通过 ${totals.failed} · 结果不完整 ${totals.unavailable} · 待执行 ${totals.pending}</p>
   <ol class="learning-list">${items.map((item,index)=>`<li><div><code>${esc(item.deliveryId)}</code>
    <p>${item.result?esc(labels[item.result.status]):'待执行'}</p></div>
    <button data-review-batch-item="${index}">${item.result?'查看复验记录':'查看交付'}</button></li>`).join('')}</ol>
   <div class="actions">${batch.next?'<button data-review-batch-next>复验下一条</button>':''}
    <button data-review-batch-export>下载批次摘要</button></div>`;
  for(const button of detail.querySelectorAll('[data-review-batch-item]')){
   const item=items[Number(button.dataset.reviewBatchItem)];
   button.onclick=()=>showDelivery(item.deliveryId,item.track,item.result?item.reviewId:null);
  }
  detail.querySelector('[data-review-batch-export]').onclick=()=>download(batch,'devlabs-review-batch.json');
  const next=detail.querySelector('[data-review-batch-next]');
  if(next)next.onclick=async()=>{
   if(running)return;
   next.disabled=true;running=true;picker.disabled=true;syncSelection();
   status.textContent='正在复验下一条交付…';
   try{
    const updated=await request(endpoint,{action:'next',id:batch.id});
    status.textContent='复验已登记。';
    render(updated);
   }catch(error){status.textContent=error.message;}
   finally{running=false;picker.disabled=false;next.disabled=false;syncSelection();}
  };
 }
 async function load(id){
  const version=++reportVersion;
  detail.replaceChildren();
  if(!id)return;
  try{
   const batch=await request(endpoint+'?'+new URLSearchParams({id}));
   if(version===reportVersion)render(batch);
  }catch(error){if(version===reportVersion)status.textContent=error.message;}
 }
 async function refresh(id=picker.value){
  const {items}=await request(endpoint);
  picker.replaceChildren(new Option('选择批次',''));
  for(const item of items)picker.add(new Option(new Date(item.createdAt).toLocaleString('zh-CN')+' · '+item.size+' 条 · '+item.id.slice(0,8),item.id));
  if(items.some(item=>item.id===id))picker.value=id;
 }
 picker.onchange=()=>load(picker.value);
 create.onclick=async()=>{
  running=true;picker.disabled=true;syncSelection();
  status.textContent='正在检查所选交付…';
  try{
   const batch=await request(endpoint,{action:'create',deliveryIds:[...selected]});
   await refresh(batch.id);
   status.textContent='已创建复验批次。';
   render(batch);
  }catch(error){status.textContent=error.message;}
  finally{running=false;picker.disabled=false;syncSelection();}
 };
 refresh().catch(error=>{status.textContent=error.message;});
 return {
  bindSelection(input,id){
   input.checked=selected.has(id);
   input.onchange=()=>{
    if(input.checked){
     if(selected.size>=8){input.checked=false;status.textContent='每批最多选择 8 条交付。';return;}
     selected.add(id);
    }else selected.delete(id);
    syncSelection();
   };
  }
 };
}
