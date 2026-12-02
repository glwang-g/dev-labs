import {bindCodeEditor} from './code-editor.js';
import {session} from './account-api.js';
import {bindGuidedPractice,guidedPracticeMarkup} from './guided-practice.js';

const escape = value => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export function bindInventory({post,deviceStore,repair=false}) {
  const root=document.querySelector('#inventory-root');
  const key='devlabs-inventory-draft:'+(repair?'repair:':'')+(session.principal?.id||'local');
  let model,editor,busy=false,disposed=false,conflict=false;
  const browserDraft=()=>{
    try {return JSON.parse(deviceStore.getItem(key));} catch {return null;}
  };
  function draw() {
    const local=browserDraft();
    const sameCase=['stock','quantity','expected'].every(key=>
      String(local?.regression?.[key]??'')===String(model.regression?.[key]??''));
    conflict=Boolean(local&&(!sameCase||local.code!==model.code)&&local.revision!==model.revision);
    editor?.dispose();
    root.innerHTML=`<div class="intro"><div><h1>${escape(model.title)}</h1><p>${escape(model.brief)}</p></div></div>
      <section class="panel below-body club-body"><p>${escape(model.contract)}</p>
        ${model.practiceAvailable?guidedPracticeMarkup('release-regression','验证修复没有破坏旧规则'):''}
        <details><summary>本机练习仓库</summary><p class="path">${escape(model.directory)}</p><p>可运行 <code>node check.cjs</code> 验证公开示例。</p>
        ${repair?'<p>保存用例后可运行 <code>node repair-check.cjs</code> 复查重复撤销。</p>':''}</details>
        ${conflict?`<details open><summary>比较本机与浏览器草稿</summary><pre>${escape(model.code)}</pre>
          <pre>${escape(local.code)}</pre>${repair?`<p>本机用例 ${escape(JSON.stringify(model.regression)||'暂无')}</p><p>浏览器用例 ${escape(JSON.stringify(local.regression)||'暂无')}</p>`:''}<div class="actions"><button type="button" data-inventory-resolve="server">使用本机版本</button>
          <button type="button" data-inventory-resolve="browser">使用浏览器版本</button></div></details>`:''}
        <label class="field-label">store.cjs<textarea id="inventory-code" class="text-field" rows="14" ${conflict?'readonly':''}>${escape(local?.code??model.code)}</textarea></label>
        ${repair?`<fieldset class="club-fields"><legend>补一条回归用例</legend>
          ${Object.entries({stock:'初始库存',quantity:'预留数量',expected:'同一订单撤销两次后应剩多少'}).map(([name,label])=>
            `<label class="field-label">${label}<input type="number" min="0" max="100000" id="repair-${name}" class="text-field" value="${escape(local?.regression?.[name]??model.regression?.[name]??'')}"></label>`).join('')}</fieldset>`:''}
        <div class="actions">${[['save','保存草稿'],['check','运行 HTTP 检查'],['deliver','验收并创建提交']].map(([action,label])=>
          `<button data-inventory-action="${action}" ${conflict?'disabled':''}>${label}</button>`).join('')}</div>
        <p id="inventory-status" role="status">${escape(model.latest?.detail||'')}${model.commit?' 上次交付 '+escape(model.commit):''}</p></section>`;
    const textarea=root.querySelector('#inventory-code');
    bindGuidedPractice(root,post);
    editor=bindCodeEditor(textarea);
    function backup() {
      deviceStore.setItem(key,JSON.stringify({revision:model.revision,code:textarea.value,regression:regressionDraft()}));
      root.querySelector('#inventory-status').textContent='浏览器已暂存。';
    }
    textarea.oninput=backup;
    root.querySelectorAll('[id^=repair-]').forEach(field=>field.oninput=backup);
    root.querySelectorAll('[data-inventory-action]').forEach(button=>button.onclick=()=>run(button.dataset.inventoryAction));
    root.querySelectorAll('[data-inventory-resolve]').forEach(button=>button.onclick=()=>{
      if (button.dataset.inventoryResolve==='server') deviceStore.removeItem(key);
      else deviceStore.setItem(key,JSON.stringify({...local,revision:model.revision}));
      draw();
    });
  }
  function regressionDraft() {
    if (!repair) return undefined;
    const fields=Object.fromEntries(['stock','quantity','expected'].map(key=>[key,root.querySelector('#repair-'+key)?.value||'']));
    return Object.values(fields).some(Boolean)?fields:undefined;
  }
  async function run(action) {
    if(busy || conflict)return;
    busy=true;
    const controls=[...root.querySelectorAll('button,textarea,input')];
    controls.forEach(element=>element.disabled=true);
    try {
      const draft=regressionDraft();
      const regression=draft?Object.fromEntries(Object.entries(draft).map(([key,value])=>[key,value===''?null:Number(value)])):undefined;
      const next=await post(repair?'/api/inventory-repair':'/api/inventory-transfer',
        {action,revision:model?.revision,code:root.querySelector('#inventory-code')?.value,regression});
      if (disposed)return;
      model=next;
      if (action!=='open') deviceStore.removeItem(key);
      draw();
    } catch(error) {
      if (disposed)return;
      if (model) root.querySelector('#inventory-status').textContent=error.message;
      else {
        root.innerHTML=`<p role="alert">${escape(error.message)}</p><button>重新打开</button>`;
        root.querySelector('button').onclick=()=>run('open');
      }
    } finally {
      busy=false;
      controls.forEach(element=>element.disabled=false);
    }
  }
  run('open');
  return {async beforeLeave(){if(busy)throw new Error('库存练习正在保存或运行。');},dispose(){disposed=true;editor?.dispose();}};
}
