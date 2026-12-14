const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const format=value=>value===undefined?'未提供':JSON.stringify(value,null,2);
function diagnosticMarkup(d,error,locate){
 return `<div class="execution-diagnostic"><strong>${esc(d?.title||'执行未完成')}</strong><p>${esc(d?.message||'请结合原始错误与当前输入检查代码。')}</p>${d?.line&&locate?`<button type="button" data-error-line="${d.line}" data-error-column="${d.column||''}">定位第 ${d.line} 行${d.approximate?'附近':''}</button>`:''}<details class="raw-error"><summary>查看原始错误</summary><pre>${esc(error)}</pre></details></div>`;
}
function nextCheck(question, failedCheck, result) {
 const name=failedCheck?.name||'';
 if(result.error||failedCheck?.error){
  return ['先处理运行错误。查看上方诊断，能定位时从报错行检查，修好后用同一组输入再运行。', 'edit', '回到代码'];
 }
 if(question.kind==='predict')return ['从第一行开始记下变量的值，只在遇到赋值时更新，再核对打印语句读取的是哪个值。','edit','回到作答'];
 if(/边界|门槛|临界|等于|最后一个/.test(name)){
  if(question.debugTools)return ['用低于、刚好等于和高于门槛的三组输入分别推演。先用刚好相等的一组验证你的判断。','counterexample','去试运行反例'];
  return ['先把刚好卡在门槛的值代入，再检查门槛两侧。比较当前条件在这三种情况下会走哪一分支。','knowledge','查看相关知识点'];
 }
 if(/空数组|空输入|没有记录/.test(name))return ['用空输入推演一遍。检查循环一次也不执行时，初始值和最终返回值是否符合约定。','reference','查看空输入规则'];
 if(/取消|状态|过滤/.test(name))return ['只取一条触发差异的记录。先判断它是否应被统计，再检查代码是在什么时候读取并应用状态的。','reference','查看规则与示例'];
 if(/类型|字段|异常|安全整数/.test(name))return ['先只保留一条非法输入，核对它应该被跳过、计为拒绝还是抛错，再检查类型判断。','knowledge','查看相关知识点'];
 if(question.kind==='project')return ['从第一项未通过的契约检查。存储先核对保存后是否能读回，HTTP 先核对失败请求的状态码和返回体。','reference','查看工程契约'];
 return ['先用最小输入重现第一处差异。写下应返回的值，逐项对照实际结果，再修改一处重跑。','reference','查看输入与示例'];
}
export function runFeedbackMarkup(result,{locate=false,question}={}){
 if(!result)return '';
 const checks=result.checks||[],failed=checks.filter(c=>!c.passed&&c.status!=='unassessed'),unknown=checks.filter(c=>c.status==='unassessed'),passed=checks.filter(c=>c.passed);
 const reviewed=result.reviewOutcome==='confirmed',unassessed=result.status==='unassessed'&&!result.reviewOutcome;
 const outcome=reviewed?'✓ 人工核对确认通过':unassessed?'待核对 · 自动无法评估':result.passed?'✓ 本次运行通过':'↳ 修改后再验证';
 const retry=question&&question.id===result.questionId&&!result.passed&&!unassessed&&!reviewed
  ? nextCheck(question,failed[0],result) : null;
 const action=retry?.[1]==='knowledge'&&!question.knowledge?.topics?.length?'reference':retry?.[1];
 const step=retry? `<aside class="run-next-action"><strong>下一步</strong><p>${esc(retry[0])}</p><button type="button" data-feedback-action="${action}">${esc(action!==retry[1]?'查看输入与示例':retry[2])}</button></aside>` : '';
 const check=c=>`<article class="run-check ${c.status==='unassessed'?'check-unassessed':c.passed?'check-passed':'check-failed'}"><h4>${c.status==='unassessed'?'?':c.passed?'✓':'×'} ${esc(c.name)}</h4>${c.error||c.status==='unassessed'?diagnosticMarkup(c.diagnostic,c.error||'自动探测未能确认调用关系，没有把这项探测记为答错。',locate):''}${c.input!==undefined&&c.status!=='unassessed'?'<div class="check-value"><strong>'+ (c.inputMode==='sequence'?'连续调用的参数组':'调用参数') +'</strong><pre>'+esc(format(c.input))+'</pre></div>':''}${Object.hasOwn(c,'expected')&&c.status!=='unassessed'?'<div class="check-comparison"><div><strong>预期结果</strong><pre>'+esc(format(c.expected))+'</pre></div><div><strong>实际结果</strong><pre>'+esc(c.error?'执行中断，未返回结果':format(c.actual))+'</pre></div></div>':''}${c.detail?'<pre>'+esc(c.detail)+'</pre>':''}</article>`;
 return `<section class="run-feedback" aria-label="本次运行结果"><div class="run-feedback-heading"><strong class="${reviewed||result.passed?'passed':unassessed?'unassessed':'failed'}">${outcome}${checks.length?' · '+(unknown.length?passed.length+' 项自动通过 · '+unknown.length+(reviewed?' 项人工确认':result.reviewOutcome==='needs-practice'?' 项复核建议补练':' 项待核对')+(failed.length?' · '+failed.length+' 项未通过':''):passed.length+'/'+checks.length+' 项检查通过'):''}</strong><span class="result-freshness" role="status">本次提交的执行结果</span></div>${result.error&&!checks.some(c=>c.error)?diagnosticMarkup(result.diagnostic,result.error,locate):''}${result.output!==undefined?'<p>实际输出：<code>'+esc(result.output)+'</code></p>':''}${unassessed?'<p>已自动进入教师核对队列，不计为答错。原代码与草稿保留，可继续探索其他 Lab。</p>':''}${reviewed?'<p>原自动结果保留，人工核对结论单独记录。</p>':''}${failed.slice(0,1).map(check).join('')}${failed.length>1?'<details class="more-failed-checks"><summary>查看其余失败检查（'+(failed.length-1)+'）</summary>'+failed.slice(1).map(check).join('')+'</details>':''}${unknown.map(check).join('')}${passed.length?'<details class="passed-checks"><summary>已通过的检查（'+passed.length+'）</summary>'+passed.map(check).join('') :''}${step||(!result.passed&&!unassessed&&!reviewed?'<p class="muted">对照输入与需求检查代码，修改后再次点击“运行并检查”。</p>':'<p class="muted">训练结果已记录；单元能力仍以独立考核为准。</p>')}</section>`;
}
export function bindRunFeedback(host,textarea,editor,result){
 const panel=host.querySelector('.run-feedback');if(!panel||!textarea||!result)return ()=>{};
 const update=()=>{const stale=result.code!==null&&result.code!==undefined&&textarea.value!==result.code;panel.dataset.stale=String(stale);panel.querySelector('.result-freshness').textContent=stale?'代码已修改，下面是上次结果；请重新运行。':'本次提交的执行结果';panel.querySelectorAll('[data-error-line]').forEach(b=>b.disabled=stale);if(stale)editor?.clear();};
 const listeners=[];
 panel.querySelectorAll('[data-error-line]').forEach(b=>{const fn=()=>{if(!b.disabled)editor?.locate(Number(b.dataset.errorLine),Number(b.dataset.errorColumn)||null);};b.addEventListener('click',fn);listeners.push(()=>b.removeEventListener('click',fn));});
 textarea.addEventListener('input',update);update();
 return ()=>{textarea.removeEventListener('input',update);listeners.forEach(fn=>fn());};
}
