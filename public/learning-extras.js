import {apiFetch,session} from './account-api.js';
import {bindCodeEditor} from './code-editor.js';

export const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const button=(view,label)=>`<button data-view="${view}">${label}</button>`;
const heading=title=>`<div class="intro"><div><h1>${title}</h1></div></div>`;
const displayDate=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('zh-CN'):'';
const starterOutcome=item=>item.error?'运行未完成':item.predictionMatched?'预测一致':'预测与实际不同';

function starterComparison(item) {
  return `<div class="output-comparison">
    <div><span>预测输出</span><pre>${escape(item.prediction)}</pre></div>
    <div><span>实际输出</span><pre>${escape(item.error||(item.output===''?'（空输出）':item.output??'（无记录）'))}</pre></div>
  </div>`;
}

export function guideMarkup(workspace) {
  return heading('第一次使用 DevLabs')+`<section class="panel below-body club-body">
    ${workspace==='teacher'?`<h2>准备并开始试教</h2>
      <div class="actions">${button('club-pilot','打开试教开场检查')} ${button('followups','查看跟进队列')}${session.trial?'':button('custom-teacher','自编题与共备')}</div>`:
      `<h2>先跑一次报名</h2><p>看看只剩一个名额时小林应进入哪张名单。先做预测，再点「试一次：小林报名」看实际结果。</p>
      <div class="actions">${button('club','进入社团报名项目')}${button('device','设备预检')}${session.trial?'':button('route','从 S0 开始')}</div>
      ${session.trial?'':`<h2>继续练习和交付</h2><p>S0 练预测，S1 练写代码和找错误，S2 练真实工程与 Git 交付。</p>
      <div class="actions">${button('starter','零基础练习区')} ${button('todo','学习待办')} ${button('custom-student','教师小题')}
        ${button('inventory-repair','工程故障排查')} ${button('portfolio','我的作品页')}</div>`}`}</section>
    <section id="guide-steps" class="panel below-body club-body"><p role="status">正在读取项目指南…</p></section>`;
}

async function read(endpoint,body) {
  const response=await apiFetch(endpoint,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const value=await response.json();
  if (!response.ok) throw new Error(value.error||'读取失败');
  return value;
}

export async function loadGuide(workspace) {
  const root=document.querySelector('#guide-steps');
  try {
    const guide=await read('/api/quick-start');
    if (!root?.isConnected) return;
    const markup=line=>escape(line.replace(/\[([^\]]+)\]\(([^)]+)\)/g,'$1').replaceAll('`',''))
      .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
    root.innerHTML='<h2>'+(workspace==='teacher'?'教师操作步骤':'学生操作步骤')+'</h2><ol>'+
      guide[workspace].map(line=>'<li>'+markup(line)+'</li>').join('')+'</ol>';
  } catch(error) {
    if (root?.isConnected)root.textContent=error.message;
  }
}

export function bindExtra(view,{onNavigate,deviceStore}={}) {
  const root=document.querySelector('#learning-extra');
  let disposed=false,busy=false,codeEditor;
  function draw(html) {
    if (disposed) return;
    codeEditor?.dispose();
    root.innerHTML=html;
  }
  function fail(error) {
    if (disposed) return;
    const status=root.querySelector('[data-extra-status]');
    if (status) status.textContent=error.message;
    else {
      draw(`<p role="alert">${escape(error.message)}</p><button id="extra-retry">重试</button>`);
      root.querySelector('button').onclick=open;
    }
  }
  async function act(work) {
    if(busy||disposed)return;
    busy=true;
    const elements=[...root.querySelectorAll('button,input,textarea,select')].filter(el=>!el.disabled);
    elements.forEach(el=>{el.disabled=true;});
    try { await work(); } catch(error){fail(error);}
    finally {busy=false;elements.forEach(el=>{el.disabled=false;});}
  }
  function readPreference(key) {
    try { return JSON.parse(deviceStore?.getItem(key)??'null'); }
    catch { return null; }
  }
  function savePreference(key,value) {
    try { deviceStore?.setItem(key,JSON.stringify(value)); }
    catch {}
  }

  async function device() {
    const report=await read('/api/device-check');
    draw(heading('试教设备预检')+`<section class="panel below-body club-body">
      <ul><li>连接 ${report.https?'HTTPS 已就绪':report.requiresHttps?'需要老师提供的 HTTPS 地址':'当前为本机连接'}</li>
      <li>登录 ${report.accountMode?(report.loggedIn?'学生已登录':'需要登录学生账号'):'单学员模式'}</li>
      <li>${!report.accountMode?'单学员模式可直接练习':report.bound?'师生已绑定':'等待师生绑定'}</li>
      <li>${report.session?'场次 '+escape(report.session.title):'当前没有已加入的场次'}</li></ul>
      <div class="actions">${report.accountMode&&!report.loggedIn?'<a href="/?account=1">前往登录</a>':''}
      ${report.session?'<button id="device-confirm">确认本设备就绪</button>':''}<button id="device-refresh">重新检查</button></div>
      <p role="status" data-extra-status></p></section>
      ${session.trial?'':`<section class="panel below-body club-body">
        <h2>跨栈练习环境</h2>
        <p>检查运行 DevLabs 服务的电脑是否可以启动 Python。</p>
        <button id="device-python">检查 Python</button><p id="device-python-status" role="status"></p>
      </section>`}`);
    if(disposed)return;
    root.querySelector('#device-refresh').onclick=()=>act(device);
    const python=root.querySelector('#device-python');
    if (python) python.onclick=()=>act(async()=>{
      const {python:runtime}=await read('/api/runtime-check');
      const message={ready:`Python ${runtime.version} 已就绪。`,
        unsupported:`当前为 Python ${runtime.version}，需要 ${runtime.minimum} 或更高版本。`,
        unavailable:`无法启动 python3。请检查服务所在电脑是否已安装 Python ${runtime.minimum} 或更高版本。`};
      root.querySelector('#device-python-status').textContent=message[runtime.status];
    });
    const confirm=root.querySelector('#device-confirm');
    if(confirm)confirm.onclick=()=>act(async()=>{
      await read('/api/device-check',{action:'confirm'});
      root.querySelector('[data-extra-status]').textContent='就绪信息已记录，老师可以在本场复盘查看。';
    });
  }

  let exerciseId=readPreference('devlabs-starter-exercise');
  const starterDrafts=new Map();
  function starter(model) {
    const current=model.exercises.find(e=>e.id===exerciseId)||model.exercises[0];
    const last=model.history.findLast(item=>item.exercise===current.id);
    const key='devlabs-starter-draft:'+current.id;
    const stored=starterDrafts.get(current.id)??readPreference(key);
    const draft=typeof stored?.code==='string'&&typeof stored?.prediction==='string'?stored:last;
    draw(heading('零基础练习区')+`<section class="panel below-body club-body" id="starter-practice">
      <label class="field-label">练习<select class="text-field" id="starter-select">${model.exercises.map(e=>`<option value="${e.id}" ${e===current?'selected':''}>${escape(e.title)}</option>`).join('')}</select></label>
      <p>${escape(current.brief)}</p><form class="club-fields">
      <label class="field-label">要运行的代码<textarea class="text-field" name="code" rows="7" required maxlength="4000"></textarea></label>
      <label class="field-label">预测输出<textarea class="text-field" name="prediction" rows="2" maxlength="400" required></textarea></label>
      <div class="actions"><button class="primary" aria-keyshortcuts="Control+Enter Meta+Enter">运行并对照</button><button type="button" id="starter-reset">恢复初始代码</button></div>
      <p class="muted">快捷键 Ctrl / ⌘ + Enter</p>
      <p data-extra-status role="status" tabindex="-1"></p>
      ${last?`<div data-starter-output>${starterComparison(last)}</div>`:''}</form>
      ${model.history.length?`<details class="learning-history"><summary>最近的练习记录（${model.history.length}）</summary>${model.history.slice().reverse().map(item=>
        `<details><summary>${escape(model.exercises.find(e=>e.id===item.exercise)?.title||item.exercise)} · ${starterOutcome(item)} · ${escape(displayDate(item.at))}</summary>
          ${starterComparison(item)}<p>当时的代码</p><pre class="terminal">${escape(item.code)}</pre></details>`).join('')}</details>`:''}</section>`);
    if(disposed)return;
    const form=root.querySelector('form');
    const status=form.querySelector('[data-extra-status]');
    form.elements.code.value=draft?.code??current.code;
    form.elements.prediction.value=draft?.prediction??'';
    codeEditor=bindCodeEditor(form.elements.code);
    function showResult() {
      const changed=last&&(form.elements.code.value!==last.code||form.elements.prediction.value.trim()!==last.prediction);
      const output=form.querySelector('[data-starter-output]');
      if (output) output.hidden=Boolean(changed);
      status.textContent=changed?'输入已改动，可以重新运行。':last?starterOutcome(last):'';
    }
    form.oninput=()=>{
      const values=Object.fromEntries(new FormData(form));
      starterDrafts.set(current.id,values);
      savePreference(key,values);
      showResult();
    };
    showResult();
    root.querySelector('select').onchange=event=>{
      exerciseId=event.target.value;
      savePreference('devlabs-starter-exercise',exerciseId);
      starter(model);
      root.querySelector('select').focus();
    };
    root.querySelector('#starter-reset').onclick=()=>{
      if (form.elements.code.value===current.code&&!form.elements.prediction.value) return;
      if (!window.confirm('恢复初始代码并清空当前预测？')) return;
      form.elements.code.value=current.code;form.elements.prediction.value='';
      form.elements.code.dispatchEvent(new Event('input',{bubbles:true}));
      form.elements.code.focus();
    };
    form.onkeydown=event=>{
      if (event.key!=='Enter'||event.isComposing||event.repeat||!(event.ctrlKey||event.metaKey)) return;
      event.preventDefault();
      form.requestSubmit();
    };
    form.onsubmit=event=>{
      event.preventDefault();
      exerciseId=current.id;
      const values=Object.fromEntries(new FormData(form));
      act(async()=>{
        const updated=await read('/api/starter-practice',{action:'run',exercise:current.id,...values});
        starter(updated);
        const status=root.querySelector('[data-extra-status]');
        status.focus({preventScroll:true});
        status.scrollIntoView({block:'center'});
      });
    };
  }

  const filters={kind:'',search:'',order:'oldest'};
  function followups(items) {
    const labels={'practice-review':'补练待追问','evaluation-review':'自动验收待核对','delivery-review':'交付待复查',retest:'复测已开放'};
    draw(heading('教师跟进队列')+`<section class="panel below-body club-body">
      <div class="learning-filters">
        <label class="field-label">搜索学员或事项<input type="search" class="text-field" id="followup-search" maxlength="160" value="${escape(filters.search)}"></label>
        <label class="field-label">事项类型<select class="text-field" id="followup-kind">
          <option value="">全部（${items.length}）</option>
          ${Object.entries(labels).map(([kind,label])=>`<option value="${kind}" ${filters.kind===kind?'selected':''}>${label}（${items.filter(item=>item.kind===kind).length}）</option>`).join('')}
        </select></label>
        <label class="field-label">记录时间<select class="text-field" id="followup-order">
          <option value="oldest">较早优先</option><option value="newest" ${filters.order==='newest'?'selected':''}>较新优先</option></select></label>
        <button type="button" id="followup-refresh">刷新队列</button>
      </div>
      <p data-extra-status role="status"></p><ul class="learning-list" id="followup-rows"></ul>
    </section>`);
    const rows=root.querySelector('#followup-rows');
    const status=root.querySelector('[data-extra-status]');
    function showItems() {
      const search=filters.search.trim().toLocaleLowerCase();
      const matching=items.filter(item=>(!filters.kind||item.kind===filters.kind)&&
        [item.learner,item.label].some(value=>String(value??'').toLocaleLowerCase().includes(search)));
      matching.sort((a,b)=>{
        const left=Date.parse(a.at),right=Date.parse(b.at);
        if (!Number.isFinite(left)) return Number(Number.isFinite(right));
        if (!Number.isFinite(right)) return -1;
        return filters.order==='oldest'?left-right:right-left;
      });
      rows.innerHTML=matching.map(item=>{
        const view=item.unitId?'teaching':'club-pilot';
        const href='/?'+new URLSearchParams({learner:item.learnerId||'',view,unit:item.unitId||'',scope:'all'});
        const date=displayDate(item.at);
        return `<li><div><strong>${escape(item.learner)} · ${labels[item.kind]}</strong><p>${escape(item.label)}</p>
          ${date?`<time class="muted" datetime="${escape(item.at)}">${escape(date)}</time>`:''}</div>
          ${item.learnerId?`<a href="${escape(href)}">查看学生记录</a>`:`<button data-followup="${view}" data-unit="${escape(item.unitId)}">查看学生记录</button>`}</li>`;
      }).join('');
      rows.hidden=matching.length===0;
      status.textContent=items.length?`显示 ${matching.length} / ${items.length} 项`+(matching.length?'':'，没有匹配的记录。'):'暂无待跟进的记录。';
      rows.querySelectorAll('[data-followup]').forEach(control=>control.onclick=()=>onNavigate(control.dataset.followup,control.dataset.unit));
    }
    for (const [id,event] of [['search','input'],['kind','change'],['order','change']]) {
      root.querySelector('#followup-'+id).addEventListener(event,event=>{
        filters[id]=event.target.value;
        showItems();
      });
    }
    root.querySelector('#followup-refresh').onclick=()=>act(async()=>{
      followups((await read('/api/followups')).items);
      root.querySelector('#followup-refresh').focus();
    });
    showItems();
  }

  function portfolio(items) {
    const stored=readPreference('devlabs-portfolio-selection');
    const preferences=Array.isArray(stored)?stored:[];
    const kinds={training:'工程训练',independent:'独立复测',revision:'修订验收',migration:'跨语言独立验收'};
    const groups=Map.groupBy(items,item=>item.track);
    draw(heading('我的作品页')+`<section class="panel below-body club-body">
      ${items.length?`<form class="club-fields">
        <label class="field-label">验收类型<select id="portfolio-kind" class="text-field"><option value="">全部验收</option>
          ${Object.entries(kinds).filter(([id])=>items.some(item=>item.kind===id)).map(([id,label])=>
            `<option value="${id}">${label}</option>`).join('')}</select></label>
        <label><input type="checkbox" id="portfolio-all"> 全选项目</label>
        ${[...groups].map(([track,entries])=>`<fieldset class="club-fields" data-portfolio-group><legend>${escape(track)}</legend>
          ${entries.map(item=>`<label data-portfolio-kind="${escape(item.kind)}"><input type="checkbox" name="project" value="${escape(item.id)}"
            ${preferences.includes(item.id)?'checked':''}> ${escape(item.title)} · ${kinds[item.kind]}</label>`).join('')}</fieldset>`).join('')}
        <p data-extra-status role="status"></p><div id="portfolio-preview"></div>
        <div class="actions"><button type="submit" id="portfolio-download" disabled>下载 Markdown</button><button type="button" id="portfolio-copy" disabled>复制 Markdown</button></div></form>`:
        '<p>先完成一个项目的 Git 交付，该项目就会出现在这里。</p>'}</section>`);
    if(!items.length)return;
    const form=root.querySelector('form');
    const all=form.querySelector('#portfolio-all');
    const download=form.querySelector('#portfolio-download');
    const copy=form.querySelector('#portfolio-copy');
    const status=form.querySelector('[data-extra-status]');
    let selected=[],markdown='';
    function preview(remember=false){
      const values=new FormData(form).getAll('project');
      if (remember) savePreference('devlabs-portfolio-selection',values);
      selected=items.filter(item=>values.includes(item.id));
      markdown='# DevLabs 作品\n\n'+selected.map(item=>`## ${item.title}\n\n${item.track} · ${kinds[item.kind]}\n\n${item.problem}\n\n${item.change}\n\n${item.verification}\n\n提交：${item.commit}`).join('\n\n');
      root.querySelector('#portfolio-preview').innerHTML=selected.map(item=>`<article><h2>${escape(item.title)}</h2>
        <p>${escape(item.track)} · ${kinds[item.kind]}</p><p>${escape(item.problem)}</p><p>${escape(item.change)}</p>
        <p>${escape(item.verification)}</p><code>${escape(item.commit)}</code></article>`).join('');
      all.checked=selected.length===items.length;
      all.indeterminate=selected.length>0&&selected.length<items.length;
      download.disabled=copy.disabled=!selected.length;
      status.textContent=`已选择 ${selected.length} / ${items.length} 个项目。`;
    }
    form.onchange=event=>{
      if (event.target.id==='portfolio-kind') {
        for (const label of form.querySelectorAll('[data-portfolio-kind]')) {
          label.hidden=Boolean(event.target.value&&label.dataset.portfolioKind!==event.target.value);
        }
        for (const group of form.querySelectorAll('[data-portfolio-group]')) {
          group.hidden=!group.querySelector('[data-portfolio-kind]:not([hidden])');
        }
        return;
      }
      if (event.target===all) form.querySelectorAll('[name="project"]').forEach(input=>{input.checked=all.checked;});
      preview(true);
    };
    copy.onclick=()=>act(async()=>{
      if(!navigator.clipboard?.writeText) throw new Error('浏览器无法访问剪贴板，可以下载 Markdown。');
      try { await navigator.clipboard.writeText(markdown); }
      catch { throw new Error('复制失败，可以下载 Markdown。'); }
      status.textContent='已复制所选项目的 Markdown。';
    });
    form.onsubmit=event=>{
      event.preventDefault();
      if(!selected.length)return;
      const url=URL.createObjectURL(new Blob([markdown],{type:'text/markdown;charset=utf-8'}));
      const link=document.createElement('a');link.href=url;link.download='devlabs-portfolio.md';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    preview();
  }

  function open() {
    return act(async()=>{
      if(view==='device') await device();
      if(view==='starter') starter(await read('/api/starter-practice',{action:'open'}));
      if(view==='followups') followups((await read('/api/followups')).items);
      if(view==='portfolio') portfolio((await read('/api/portfolio')).items);
    });
  }
  open();
  return {async beforeLeave(){if(busy)throw new Error('此操作正在保存，请稍后切换。');},dispose(){disposed=true;codeEditor?.dispose();}};
}
