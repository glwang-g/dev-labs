const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const outcomes = {passed:'通过', failed:'未通过', unavailable:'工具链不可用', interrupted:'运行中断'};
const piSource = 'https://github.com/yannelli/pi-rust/blob/8b7d60b853792278546452cecef7f595638f512c/crates/';
const sourcePages = {loop:'pi-agent/src/agent_loop.rs#L211', replay:'pi-coding-agent/src/session/context.rs', stream:'pi-agent/src/agent_loop.rs#L356',
  tail:'pi-coding-agent/src/tools/truncate.rs'};
const original = 'https://github.com/earendil-works/pi/blob/c37506648fd2a4327296e577ec7b4fd19d173840/packages/coding-agent/test/tools.test.ts#L864';

export function bindRustPi({post,deviceStore,ai,remote=false}) {
  const root = document.querySelector('#rust-pi-root');
  let data, timer, disposed = false, busy = false, pending = Promise.resolve();
  const one = selector => root.querySelector(selector);
  const report = text => {if (!disposed && one('[data-status]')) one('[data-status]').textContent = text;};
  const key = () => 'devlabs-rust-pi:'+data.path;
  const draft = () => ({code:one('#pi-code').value, prediction:one('#pi-prediction').value});
  const dirty = () => data && one('#pi-code') && (draft().code !== data.source || draft().prediction !== data.prediction);
  function backup() {
    if (!dirty()) return;
    try { deviceStore.setItem(key(),JSON.stringify({...draft(),version:data.version})); } catch {}
  }
  function save() {
    clearTimeout(timer);
    const writing = pending.catch(()=>{}).then(async()=>{
      if (disposed || !dirty()) return;
      const input = draft();
      data = await post('/api/rust-pi',{action:'save',lab:data.lesson.id,version:data.version,...input});
      if (dirty()) backup();
      else {deviceStore.removeItem(key()); report('草稿已保存');}
    });
    pending = writing;
    return writing;
  }
  function draw() {
    if (disposed) return;
    const {lesson,catalog,last} = data;
    const link = sourcePages[lesson.id];
    root.innerHTML = `<div class="intro"><div><h1>用 Rust 构建 AI Agent</h1><p>从一次 read 调用开始，追踪消息、恢复会话，再修复 Pi 的真实输出缺陷。${remote?'在浏览器编辑代码，由 xshow2 编译并验收。':'练习使用本地 Cargo 和脚本化模型。'}</p></div></div>
      <nav class="pi-labs" aria-label="Rust 学习单元">${catalog.map(x=>`<button data-lab="${x.id}" ${x.locked?'disabled':''} ${x.id===lesson.id?'aria-current="step"':''}>${esc(x.title)}<small>${esc(x.locked ? x.locked+(x.dueAt?' · '+new Date(x.dueAt).toLocaleDateString():'') : x.kind+(x.passed?' · 已通过':''))}</small></button>`).join('')}</nav>
      <section class="panel below-body pi-lesson"><h2>${esc(lesson.title)}</h2><p>${esc(lesson.brief)}</p><p class="muted">${esc(lesson.rust)}</p>
      <label for="pi-prediction">运行前预测 · ${esc(lesson.before)}</label><textarea id="pi-prediction" maxlength="3000" rows="2"></textarea>
      <label for="pi-code">src/lib.rs</label><textarea id="pi-code" rows="17" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
      <div class="actions"><button data-act="run">${remote?'运行远端验收':'运行 Cargo 验收'}</button><button data-act="save">保存草稿</button>
      ${data.moreHints?'<button data-act="hint">下一条提示</button>':''}${!data.moreHints&&!data.hints.length?'<span>独立作答</span>':''}</div>
      <p data-status role="status"></p>${data.hints.map(h=>'<p class="callout">'+esc(h)+'</p>').join('')}
      ${last?`<h3>上次验收 · ${outcomes[last.outcome]}${last.current?'':'（较早版本）'}</h3><pre class="pi-log">${esc(last.output)}</pre>`:''}
      ${lesson.kind!=='独立考核'&&lesson.kind!=='延迟复测'&&ai?`<details><summary>向 AI 导师提问</summary>
      <label for="pi-question">描述你的判断和卡住的位置。发送时会附上本题代码。</label><textarea id="pi-question" rows="2" maxlength="2000"></textarea>
      <button data-act="coach">发送问题与代码</button>${data.coach?`<p>${esc(data.coach.answer)}</p>`:''}</details>`:''}
      ${['batch','retest'].includes(lesson.id)&&last?.outcome==='failed'?'<p>补练建议：回到工具调用训练，追踪每条结果的调用 ID，再返回本题重试。 <button data-lab="loop">回到调用训练</button></p>':''}
      <details><summary>${remote?'验收方式与参考资料':'本地工程与自主验证'}</summary>${remote?'<p>提交的 lib.rs 会与本题固定用例一起在远端运行。草稿和验收结果会保存到账号。</p>':`<p>在 src 上一级目录运行 <code>cargo test --locked --offline -- --nocapture</code>。可在 tests/ 下添加自己的反例，平台会用独立副本重新验收。</p><code class="pi-path">${esc(data.path)}</code>`}
      ${link?`<p><a href="${piSource+link}" target="_blank" rel="noreferrer">阅读 Pi Rust 对应源码 ↗</a></p>`:''}
      ${lesson.id==='tail'?`<a href="${original}" target="_blank" rel="noreferrer">对照官方长行回归用例 ↗</a>`:''}</details></section>
      <section class="panel below-body"><h2>最近验收</h2>${data.attempts.length?data.attempts.slice().reverse().map(a=>`<p>${esc(catalog.find(l=>l.id===a.lab)?.title)} · ${esc(a.kind)} · ${outcomes[a.outcome]} · ${esc(new Date(a.at).toLocaleString())}</p>`).join(''):'<p>完成一次运行后，这里会记录代码版本和结果。</p>'}</section>`;
    one('#pi-code').value=data.source; one('#pi-prediction').value=data.prediction;
    let local;
    try { local=JSON.parse(deviceStore.getItem(key())); } catch {}
    if (local && local.version===data.version) {
      one('#pi-code').value=local.code; one('#pi-prediction').value=local.prediction;
      report('已恢复浏览器草稿');
    } else if (local) {
      const conflict=document.createElement('details');
      const title=document.createElement('summary'); title.textContent='查看未同步的旧草稿';
      const code=document.createElement('pre'); code.className='pi-log'; code.textContent=local.prediction+'\n'+local.code;
      conflict.append(title,code); one('[data-status]').after(conflict);
    }
    root.oninput=e=>{if(e.target.id==='pi-question')return;backup();report('正在保存…');clearTimeout(timer);timer=setTimeout(()=>save().catch(e=>report(e.message)),650);};
    root.onclick=e=>{
      const button=e.target.closest('button');
      if (!button || busy || button.disabled) return;
      act(button.dataset.lab?'open':button.dataset.act,button.dataset.lab).catch(error=>report(error.message));
    };
  }
  async function act(action,lab) {
    busy=true;
    try {
      for (const el of root.querySelectorAll('textarea')) el.readOnly=true;
      await save();
      if (action==='save'){report('草稿已保存');return;}
      if (action==='run') report('正在编译并运行独立检查…');
      data=await post('/api/rust-pi',{action,lab:lab||data.lesson.id,version:data.version,question:one('#pi-question')?.value,...draft()});
      draw();
    } finally {
      busy=false;
      for (const el of root.querySelectorAll('textarea')) el.readOnly=false;
    }
  }
  const open=()=>post('/api/rust-pi',{action:'open'}).then(result=>{data=result;draw();}).catch(error=>{
    if (!disposed){root.textContent=error.message+' ';const retry=document.createElement('button');retry.textContent='重试';retry.onclick=open;root.append(retry);}
  });
  open();
  return {async beforeLeave(){if(busy)throw new Error('请等待当前操作完成。');await save();},
    dispose(){backup();clearTimeout(timer);disposed=true;}};
}
