const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export function bindLineReview(root,request,{teacher=false}={}) {
  function paint(report) {
    const lines=report.code.split('\n');
    root.innerHTML=`<p>审阅提交 <code>${escape(report.commit.slice(0,12))}</code></p>
      <details ${teacher?'open':''}><summary>查看提交中的 signup.cjs</summary>
        <pre class="terminal">${lines.map((line,index)=>escape((index+1)+'  '+line)).join('\n')}</pre></details>
      ${report.diff?`<details><summary>与首次交付比较</summary><pre class="terminal">${escape(report.diff)}</pre></details>`:''}
      ${report.revisions.length?`<ol>${report.revisions.map(revision=>`<li>修订 <code>${escape(revision.commit.slice(0,12))}</code></li>`).join('')}</ol>`:''}
      ${report.comments.map(note=>`<p><strong>第 ${note.line} 行 · ${escape(note.commit.slice(0,12))}</strong><br>${escape(note.note)}</p>`).join('')||'<p>暂无教师追问。</p>'}
      ${teacher?`<form class="club-fields"><label class="field-label">行号<input class="text-field" required name="line" type="number" min="1" max="${lines.length}"></label>
        <label class="field-label">代码追问<textarea class="text-field" name="note" required maxlength="1500" rows="3"></textarea></label><button>保存逐行追问</button></form>`:
        report.comments.length?'<p>在本机练习仓库修改 signup.cjs，运行 node check.cjs 并创建新提交，再登记修订。</p><button data-register-revision>登记当前 Git 提交</button>':''}
      <p data-line-status role="status"></p>`;
    const form=root.querySelector('form');
    let receipt;
    if (form) form.onsubmit=event=>{
      event.preventDefault();
      const body=Object.fromEntries(new FormData(form)), content=JSON.stringify(body);
      if (receipt?.content!==content) receipt={content,id:crypto.randomUUID()};
      execute({action:'write-line-review',...body,commit:report.commit,requestId:receipt.id});
    };
    const register=root.querySelector('[data-register-revision]');
    if (register) register.onclick=()=>execute({action:'append-reviewed-revision'});
  }

  async function execute(body) {
    const controls=[...root.querySelectorAll('button,input,textarea')];
    controls.forEach(control=>control.disabled=true);
    if (body.action==='read-line-review') root.querySelector('[data-line-status]').textContent='正在读取提交…';
    try {
      const report=await request(body);
      if (!root.isConnected) return;
      paint(report);
      if (body.action==='write-line-review') root.querySelector('[data-line-status]').textContent='已保存逐行追问。';
      if (body.action==='append-reviewed-revision') root.querySelector('[data-line-status]').textContent='已核对当前提交。';
    } catch(error) {
      if(root.isConnected)root.querySelector('[data-line-status]').textContent=error.message;
    } finally {controls.forEach(control=>control.disabled=false);}
  }
  root.innerHTML='<button type="button">查看逐行审阅</button><p data-line-status role="status"></p>';
  root.querySelector('button').onclick=()=>execute({action:'read-line-review'});
}
