import {bindCodeEditor} from './code-editor.js';
import {bindInventoryDeliveryReview} from './inventory-delivery-review.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const sameDraft=(a,b)=>a?.code===b?.code&&a?.regression===b?.regression;
const actions={save:'同步草稿',reproduce:'在原始版本复现',check:'运行完整检查',deliver:'验收并创建 Git 提交'};
const outcomes={passed:'通过',failed:'未通过',unavailable:'未取得结果'};
const reproduction={reproduced:'反例会在原始版本失败。', 'passes-baseline':'反例在原始版本通过，请核对预期。',
  unavailable:'反例执行未完成，请检查写法后重试。'};

export function bindInventoryRetest({post,deviceStore,projectPath}) {
  const root=document.querySelector('#inventory-retest-root');
  const key='devlabs-inventory-retest:'+projectPath;
  let model,backup,deliveryReview,busy=false,disposed=false,editors=[];
  let selectedCommit=new URLSearchParams(location.search).get('commit');
  try { backup=JSON.parse(deviceStore.getItem(key)); } catch {}
  function store(value) {
    backup=value;
    try {
      if (value) deviceStore.setItem(key,JSON.stringify(value));
      else deviceStore.removeItem(key);
    } catch {}
  }
  function draw(message='') {
    editors.forEach(editor=>editor.dispose());
    if (backup&&sameDraft(backup.draft,model.draft)) store(null);
    const local=backup?.draft;
    const complete=model.status==='completed'&&!model.sceneId;
    const conflict=Boolean(backup&&(backup.revision!==model.revision||backup.sceneId!==model.sceneId||complete));
    const draft=conflict?model.draft:local||model.draft;
    const revisions=model.delivery?.revisions||[];
    const latestCommit=revisions.at(-1)?.commit||model.commit;
    const deliveries=model.commit?[model.commit,...revisions.map(item=>item.commit)]:[];
    if (!deliveries.includes(selectedCommit)) selectedCommit=latestCommit;
    const attempts=model.sceneId||selectedCommit===model.commit?model.attempts:
      (revisions.find(item=>item.commit===selectedCommit)?.attempts||[]).slice(-20);
    root.innerHTML=`<div class="intro"><div><h1>${escape(model.title)}</h1><p>${escape(model.brief)}</p></div></div>
      <section class="panel below-body club-body">
        <p>${escape(model.contract)}</p>
        <details><summary>本机复测仓库</summary><p class="path">${escape(model.directory)}</p></details>
        ${model.commit?`<p>最新交付 <code>${escape(latestCommit)}</code></p>`:''}
        ${model.sceneId?`<p>修订草稿基于 <code>${escape(model.parent.slice(0,12))}</code></p>`:''}
        ${deliveries.length>1?`<label class="field-label">查看交付版本<select class="text-field" id="retest-delivery-select">
          ${deliveries.map((commit,index)=>`<option value="${escape(commit)}" ${commit===selectedCommit?'selected':''}>
            ${index?'修订 '+index:'首次交付'} · ${escape(commit.slice(0,12))}</option>`).join('')}</select></label>`:''}
        ${model.commit?'<section id="inventory-delivery-review" class="inventory-delivery-review"></section>':''}
        ${conflict?`<details class="retest-conflict" open><summary>${complete?'回看浏览器未同步草稿':'比较浏览器和服务端草稿'}</summary>
          <div class="club-draft-sides">${[[model.draft,'服务端版本'],[local,'浏览器版本']].map(([value,label])=>
            `<div><h3>${label}</h3><p>store.cjs</p><pre>${escape(value.code)}</pre><p>regression.cjs</p><pre>${escape(value.regression)}</pre></div>`).join('')}</div>
          ${complete?'':`<div class="actions"><button data-retest-resolve="server">采用服务端版本</button>
            <button data-retest-resolve="local">继续编辑浏览器版本</button></div>`}</details>`:''}
        <label class="field-label" ${complete?'hidden':''}>store.cjs<textarea id="retest-code" class="text-field" rows="12" maxlength="16000" spellcheck="false"></textarea></label>
        <label class="field-label" ${complete?'hidden':''}>regression.cjs<textarea id="retest-regression" class="text-field" rows="8" maxlength="16000" spellcheck="false"></textarea></label>
        ${complete?'':'<p>反例文件导出接收 <code>createInventory</code> 的函数。用 <code>node:assert/strict</code> 校验预期。</p>'}
        ${complete?'<button data-inventory-edit="start-revision">从最新提交开始修订</button>':`<div class="actions">${Object.entries(actions).map(([action,label])=>
          `<button data-inventory-edit="${action}" ${conflict?'disabled':''}>${action==='deliver'&&model.sceneId?'验收并交付修订':label}</button>`).join('')}
          <button data-inventory-edit="open">读取服务器草稿</button></div>`}
        <p id="inventory-retest-status" role="status">${escape(message||(local&&!conflict?'当前是浏览器草稿。':reproduction[model.reproduction?.status]))}</p>
        ${attempts.length?`<details ${message?'open':''}><summary>最近的验收记录（${attempts.length}）</summary>
          <ol class="learning-list">${attempts.slice().reverse().map(attempt=>`<li><div>
            <strong>${attempt.action==='deliver'?'交付检查':'独立检查'} · ${attempt.passed?'全部通过':'还有检查待处理'}</strong>
            <p>${escape(new Date(attempt.at).toLocaleString('zh-CN'))}${attempt.revision===model.revision?' · 当前服务器草稿':''}</p>
            ${attempt.deliveryError?`<p>${escape(attempt.deliveryError)}</p>`:''}
            <ul>${attempt.checks.map(check=>`<li>${escape(check.label)} · ${escape(outcomes[check.outcome])}</li>`).join('')}</ul>
          </div></li>`).join('')}</ol></details>`:''}
      </section>`;
    const code=root.querySelector('#retest-code'), regression=root.querySelector('#retest-regression');
    code.value=draft.code;
    regression.value=draft.regression;
    code.readOnly=regression.readOnly=conflict||complete;
    editors=complete?[]:[bindCodeEditor(code),bindCodeEditor(regression)];
    const reviewRoot=root.querySelector('#inventory-delivery-review');
    if(reviewRoot) deliveryReview=bindInventoryDeliveryReview(reviewRoot,body=>post('/api/inventory-retest',body),{
      commit:selectedCommit,evidence:model.delivery,storageKey:projectPath,
      focus:location.hash==='#inventory-delivery-review'
    });
    const selected=root.querySelector('#retest-delivery-select');
    if (selected) selected.onchange=()=>{
      if (deliveryReview?.busy) {selected.value=selectedCommit; return;}
      selectedCommit=selected.value;draw();root.querySelector('#retest-delivery-select').focus();
    };
    for (const field of [code,regression]) field.oninput=()=>{
      store({sceneId:model.sceneId,revision:model.revision,draft:{code:code.value,regression:regression.value}});
      root.querySelector('#inventory-retest-status').textContent='已编辑草稿，可同步后从其他设备继续。';
    };
    for (const button of root.querySelectorAll('[data-retest-resolve]')) button.onclick=()=>{
      store(button.dataset.retestResolve==='server'?null:{sceneId:model.sceneId,revision:model.revision,draft:local});
      draw();
    };
    for (const button of root.querySelectorAll('[data-inventory-edit]')) button.onclick=()=>run(button.dataset.inventoryEdit);
  }
  async function run(action) {
    if (busy||disposed||deliveryReview?.busy) return;
    const body=action==='open'?{action}:action==='start-revision'?
      {action,parent:model.delivery.revisions.at(-1)?.commit||model.commit}:{action,revision:model.revision,sceneId:model.sceneId,
      code:root.querySelector('#retest-code').value,regression:root.querySelector('#retest-regression').value};
    busy=true;
    const controls=[...root.querySelectorAll('button:not(:disabled), textarea')];
    controls.forEach(element=>{element.disabled=true;});
    try {
      const next=await post('/api/inventory-retest',body);
      if (disposed) return;
      const newDelivery=action==='deliver'&&(!model?.commit&&next.commit||model?.sceneId&&!next.sceneId);
      model=next;
      if (newDelivery) selectedCommit=model.delivery.revisions.at(-1)?.commit||model.commit;
      if (!['open','start-revision'].includes(action)) store(null);
      const text=action==='save'?'草稿已同步。':action==='check'||action==='deliver'?
        (newDelivery?'已创建 Git 提交。':model.attempts.at(-1)?.deliveryError||'本次验收已记录。'):'';
      draw(text);
    } catch (error) {
      if (disposed) return;
      if (model) root.querySelector('#inventory-retest-status').textContent=error.message;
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
  return {async beforeLeave(){if(busy||deliveryReview?.busy)throw new Error('库存复测正在保存或运行。');},
    dispose(){disposed=true;editors.forEach(editor=>editor.dispose());}};
}
