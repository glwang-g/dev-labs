const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const json=value=>value===undefined?'未返回结果':JSON.stringify(value,null,2);
export function debugJourneyMarkup(q){return q.debugTools?`<div class="debug-journey"><span>${q.debugTools.hasCounterexample?'✓':'①'} 构造反例</span><span>② 修复代码</span><span>③ 回归验收</span><small>${esc(q.debugTools.scaffold)}</small></div>`:'';}
export function debugWorkbenchMarkup(q,lab){
 if(!q.debugTools)return '';
 const cases=(lab.debug?.regressions||[]).filter(c=>c.questionId===q.id),trial=lab.debug?.lastTrial?.questionId===q.id?lab.debug.lastTrial:null;
 const library=lab.debug?.libraryRun?.questionId===q.id?lab.debug.libraryRun:null;
 return `<section class="debug-workbench" aria-label="自建反例与试运行"><details class="debug-test-editor" ${!cases.length?'open':''}><summary>自建反例与试运行 · 已保留 ${cases.length} 个回归用例</summary><p>${q.debugTools.sequence?'按顺序填写 2～4 组调用参数。每一组本身是参数数组，所有调用会使用同一环境。':'填写一组调用参数组成的 JSON 数组；首项是记录数组。'}</p><p class="muted">试运行最多 16 条记录，数值 0～1000000。依据需求先写预期；能暴露初始缺陷的有效反例会自动保留，完整验收时重新执行。</p><details class="test-format-example"><summary>查看参数填写格式</summary><pre>${esc(q.debugTools.formatExample?.args||'[]')}
预期：${esc(q.debugTools.formatExample?.expected||'0')}</pre><p class="muted">格式示例不一定暴露缺陷，请自行调整输入。</p></details><label class="field-label">${q.debugTools.sequence?'连续调用的参数组（JSON）':'调用参数（JSON）'}<textarea id="debug-test-args" class="text-field" rows="6" spellcheck="false" placeholder='${q.debugTools.sequence?'[[[记录1]], [[记录2]]]':'[[记录1, 记录2]]'}'>${esc(q.debugTools.defaultTest?.args||'')}</textarea></label><label class="field-label">${q.debugTools.sequence?'每次调用的预期结果数组（JSON）':'预期返回值（JSON）'}<textarea id="debug-test-expected" class="text-field" rows="3" spellcheck="false">${esc(q.debugTools.defaultTest?.expected||'')}</textarea></label><label class="field-label">这条反例验证的规则<input id="debug-test-rule" class="text-field" maxlength="80"></label><div class="actions"><button type="button" id="debug-test-run">试运行反例</button><span id="debug-test-error" role="alert"></span></div>${trial?`<article class="trial-result"><strong>${!trial.expectedValid?'预期还需核对':!trial.exposesBug?'预期正确，但尚未暴露初始缺陷':trial.candidate.passed?'已保留反例；当前代码通过此例':'已保留反例；请修复后重新验证'}</strong><p class="trial-freshness" role="status">上次试运行结果；不计为通关。</p><div class="check-comparison"><div><strong>初始缺陷代码的实际结果</strong><pre>${esc(trial.baseline.error||json(trial.baseline.actual))}</pre></div><div><strong>你当前提交代码的实际结果</strong><pre>${esc(trial.candidate.error?trial.candidate.diagnostic?.title||'执行遇到问题':json(trial.candidate.actual))}</pre></div></div>${trial.candidate.error?`<p>${esc(trial.candidate.diagnostic?.message)}</p>${trial.candidate.diagnostic?.line?'<button type="button" data-trial-line="'+trial.candidate.diagnostic.line+'">定位试运行错误行</button>':''}<details><summary>原始错误</summary><pre>${esc(trial.candidate.error)}</pre></details>`:''}${trial.candidate.logs.length?'<details open><summary>你的调试输出</summary><pre>'+esc(trial.candidate.logs.map(l=>l.level+': '+l.text).join('\n'))+'</pre></details>':''}</article>`:''}${cases.length?`<details class="student-regressions" open><summary>回归用例库</summary>
 <button type="button" id="debug-library-run">重跑保留用例</button>${library?.error?`<p>${esc(library.error)}</p>`:''}
 ${cases.map((c,index)=>{const item=library?.outcomes.find(outcome=>outcome.id===c.id);
 return `<article><strong>${esc(c.label||'反例 '+(index+1))}</strong>${item?` <span data-library-result>${item.passed?'通过':'未通过'}</span>`:''}
 <pre>${esc(json(c.test.calls||c.test.args))}\n预期：${esc(json(c.test.expected))}</pre></article>`;}).join('')}</details>`:''}</details></section>`;
}
export function bindDebugWorkbench(host,q,lab,request,editor){
 const button=host.querySelector('#debug-test-run');if(!button)return ()=>{};
 const code=host.querySelector('#route-code'),args=host.querySelector('#debug-test-args'),expected=host.querySelector('#debug-test-expected');
 const trial=lab.debug?.lastTrial?.questionId===q.id?lab.debug.lastTrial:null;
 button.onclick=()=>request('debug-test',{questionId:q.id,code:code.value,testArgs:args.value,testExpected:expected.value,rule:host.querySelector('#debug-test-rule').value});
 const rerun=host.querySelector('#debug-library-run');
 if(rerun)rerun.onclick=()=>request('debug-library-run',{questionId:q.id,code:code.value});
 const library=lab.debug?.libraryRun;
 const markLibrary=()=>{if(library&&code.value!==library.code)host.querySelectorAll('[data-library-result]').forEach(item=>item.textContent='结果待更新');};
 code.addEventListener('input',markLibrary);markLibrary();
 const update=()=>{if(!trial)return;const stale=code.value!==trial.code||args.value!==trial.inputText||expected.value!==trial.expectedText;const status=host.querySelector('.trial-freshness');if(status)status.textContent=stale?'代码或表单已修改，下面是上次试运行结果。':'上次试运行结果；不计为通关。';host.querySelectorAll('[data-trial-line]').forEach(b=>b.disabled=stale);};
 for(const el of [code,args,expected])el.addEventListener('input',update);
 const locationButton=host.querySelector('[data-trial-line]');if(locationButton)locationButton.onclick=()=>editor?.locate(Number(locationButton.dataset.trialLine));update();
 return ()=>{code.removeEventListener('input',markLibrary);for(const el of [code,args,expected])el.removeEventListener('input',update);};
}
