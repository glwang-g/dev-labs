import {pendingRequest} from './pending-request.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const date=value=>escape(new Date(value).toLocaleString('zh-CN'));
const statusNames={open:'待处理',resolved:'已解决'};

export function bindInventoryDeliveryReview(root,request,{commit,teacher=false,storageKey,evidence,focus=false}={}) {
  const pending=pendingRequest('inventory-delivery:'+storageKey+':'+commit);
  let report=evidence||{commit,comments:[],receipts:[]},busy=false;
  function draw(message='') {
    const displayed=report.comments?.filter(note=>note.commit===commit)||[];
    const fileNames=Object.keys(report.files||{});
    root.innerHTML=`<h3 tabindex="-1">库存复测交付审阅</h3>
      <p>审阅提交 <code>${escape(commit.slice(0,12))}</code></p>
      ${report.diff!==undefined?`<details open><summary>查看已交付的 Git 差异</summary>
        <pre class="terminal retest-delivery-diff" tabindex="0">${escape(report.diff)}</pre></details>`:
        '<button type="button" data-retest-action="delivery-diff">读取提交差异</button>'}
      ${fileNames.map(file=>`<details><summary>${escape(file)} 提交内容</summary>
        <pre class="terminal retest-delivery-diff" tabindex="0">${escape(report.files[file].split('\n')
          .map((line,index)=>(index+1)+'  '+line).join('\n'))}</pre></details>`).join('')}
      ${displayed.length?`<ol class="inventory-review-notes">${displayed.map(note=>{
        const status=note.events.at(-1).status;
        const next=status==='open'?'resolved':'open';
        return `<li><strong>${escape(note.file)} 第 ${note.line} 行 · ${statusNames[status]}</strong>
          <p>${escape(note.note)}</p>
          <details><summary>状态记录</summary><ol>${note.events.filter(event=>!event.unchanged).map(event=>
            `<li>${date(event.at)} · ${statusNames[event.status]}</li>`).join('')}</ol></details>
          ${teacher?`<button data-review-note="${escape(note.id)}" data-review-status="${next}">${next==='open'?'重新打开':'标记已解决'}</button>`:''}</li>`;
      }).join('')}</ol>`:'<p>暂无此提交的审阅意见。</p>'}
      ${teacher&&fileNames.length?`<form class="club-fields">
        <label class="field-label">文件<select name="file" class="text-field">${fileNames.map(file=>
          `<option value="${escape(file)}">${escape(file)}</option>`).join('')}</select></label>
        <label class="field-label">行号<input type="number" min="1" name="line" class="text-field" required></label>
        <label class="field-label">审阅意见<textarea name="note" class="text-field" required maxlength="1500" rows="3"></textarea></label>
        <button>保存审阅意见</button></form>`:''}
      <div class="actions">
        ${pending.current?'<button data-review-retry>重试上一操作</button><button data-review-cancel>清除待重试操作</button>':
          '<button data-review-recheck>重新验收已交付提交</button>'}
      </div>
      ${report.receipts?.some(receipt=>receipt.commit===commit)?`<details open><summary>提交复查回执</summary>
        <ol>${report.receipts.filter(receipt=>receipt.commit===commit).slice().reverse().map(receipt=>
          `<li><details><summary>${date(receipt.at)} · ${receipt.passed?'全部通过':'检查有待处理'}</summary>
            <ul>${receipt.checks.map(check=>`<li>${escape(check.label)} ·
              ${check.outcome==='unavailable'?'未取得结果':check.passed?'通过':'未通过'}</li>`).join('')}</ul></details></li>`).join('')}</ol></details>`:''}
      <p data-delivery-status role="status">${escape(message)}</p>`;
    root.querySelector('[data-retest-action]')?.addEventListener('click',()=>execute({action:'delivery-diff'}));
    root.querySelector('[data-review-recheck]')?.addEventListener('click',()=>mutate({action:'delivery-recheck'}));
    root.querySelector('[data-review-retry]')?.addEventListener('click',()=>execute(pending.current));
    root.querySelector('[data-review-cancel]')?.addEventListener('click',()=>{pending.set(null);draw();});
    root.querySelector('form')?.addEventListener('submit',event=>{
      event.preventDefault();
      const {file,line,note}=Object.fromEntries(new FormData(event.currentTarget));
      mutate({action:'delivery-comment',file,line,note});
    });
    for (const button of root.querySelectorAll('[data-review-note]')) button.onclick=()=>mutate({
      action:'delivery-comment-status',commentId:button.dataset.reviewNote,status:button.dataset.reviewStatus
    });
  }
  function mutate(body) {
    if (busy) return;
    if (pending.current) {
      root.querySelector('[data-delivery-status]').textContent='有一项操作待重试。';
      return;
    }
    const payload={...body,requestId:crypto.randomUUID()};
    pending.set(payload);
    execute(payload);
  }
  async function execute(payload) {
    if (busy||!payload) return;
    busy=true;
    const controls=[...root.querySelectorAll('button,input,textarea,select')];
    controls.forEach(element=>{element.disabled=true;});
    root.querySelector('[data-delivery-status]').textContent='正在读取或复查指定提交…';
    try {
      report={...report,...await request({...payload,commit})};
      if (payload.requestId) pending.set(null);
      if (root.isConnected) {
        draw(payload.action==='delivery-recheck'?'已保存复查回执。':payload.requestId?'已保存审阅记录。':'');
        if (payload.action==='delivery-diff') root.querySelector('.retest-delivery-diff')?.focus();
      }
    } catch (error) {
      if (payload.requestId&&error.status>=400&&error.status<500&&error.status!==409) pending.set(null);
      if (root.isConnected) {
        if (pending.current&&!root.querySelector('[data-review-retry]')) {
          const actions=root.querySelector('[data-review-recheck]')?.closest('.actions');
          if (actions) {
            actions.innerHTML='<button data-review-retry>重试上一操作</button><button data-review-cancel>清除待重试操作</button>';
            actions.querySelector('[data-review-retry]').onclick=()=>execute(pending.current);
            actions.querySelector('[data-review-cancel]').onclick=()=>{pending.set(null);draw();};
          }
        }
        root.querySelector('[data-delivery-status]').textContent=error.message;
      }
    } finally {
      busy=false;
      controls.forEach(element=>{element.disabled=false;});
    }
  }
  draw();
  if (focus) root.querySelector('h3').focus();
  return {get busy(){return busy;}};
}
