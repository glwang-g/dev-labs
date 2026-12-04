const statusNames={locked:'完成 S2 阶段考核后开放',error:'状态暂时无法读取',prerequisite:'建议先完成前置',
 available:'可开始',active:'进行中',scheduled:'等待复测',complete:'已交付并通过复测'};
const taskNames={prepare:'创建练习仓库',lab:'继续 Lab',practice:'查看匹配补练',verify:'重试训练验收',
 assess:'运行独立验收',deliver:'登记通过验收的 Git 提交',retest:'开始延迟复测',scheduled:'查看复测开放时间'};
const prerequisiteNames={passed:'独立验收已通过',pending:'待通过独立验收',unknown:'暂时无法核对'};

export function practiceRouteMarkup(){
 return `<section class="panel below-body teaching-section club-body" id="todo-practice-route">
  <h2>工程练习路线</h2>
  <p data-route-message role="status">正在读取工程练习路线…</p>
  <div class="actions">
   <label class="field-label">阶段<select class="text-field" data-practice-route-stage><option value="all">全部阶段</option></select></label>
   <label class="field-label">进度<select class="text-field" data-practice-route-status>
    <option value="all">全部进度</option><option value="available">可开始</option>
    <option value="active">进行中</option><option value="prerequisite">建议先完成前置</option>
    <option value="scheduled">等待复测</option><option value="complete">已完成</option>
   </select></label>
   <button data-practice-route-export disabled>下载路线进度 JSON</button>
  </div>
  <div data-route-groups></div>
 </section>`;
}

export function bindPracticeRoute(section,{escape:esc,download}){
 const message=section.querySelector('[data-route-message]');
 const stage=section.querySelector('[data-practice-route-stage]');
 const status=section.querySelector('[data-practice-route-status]');
 const exportButton=section.querySelector('[data-practice-route-export]');
 const groups=section.querySelector('[data-route-groups]');
 let report;

 function task(item){
  const label=item.retry?(item.id==='assess'?'重试独立验收':'重试延迟复测'):taskNames[item.id];
  if(!label)return '';
  if(item.dueAt)return label+' · '+new Date(item.dueAt).toLocaleString('zh-CN');
  return item.labTitle?label+' · '+item.labTitle:label;
 }
 function render(){
  if(!report)return;
  const selected=report.groups.filter(group=>stage.value==='all'||group.id===stage.value)
   .map(group=>({...group,tracks:group.tracks.filter(item=>status.value==='all'||item.status===status.value)}))
   .filter(group=>group.tracks.length);
  const {next}=report;
  message.innerHTML=next?`建议下一步 <a href="#todo-${esc(next.track)}">${esc(next.title)}</a> · ${esc(task(next))}`:
   '当前没有可继续的工程练习。';
  groups.innerHTML=selected.length?selected.map(group=>`<section class="practice-route-stage"><h3>${esc(group.title)}</h3>
   <ol class="learning-list">${group.tracks.map(item=>`<li><div>
    <a href="#todo-${esc(item.id)}"><strong>${esc(item.title)}</strong></a>
    <p>${esc(item.reason??statusNames[item.status])}${item.qualification==='passed'?' · 独立验收通过':''}</p>
    ${item.unreadableReceipts?`<p>${item.unreadableReceipts} 份回执不可读取。</p>`:''}
    ${['active','scheduled'].includes(item.status)&&task(item.next)?`<p>${esc(task(item.next))}</p>`:''}
    ${item.prerequisites.length?`<p class="muted">建议前置 ${item.prerequisites.map(prior=>
     `<a href="#todo-${esc(prior.id)}">${esc(prior.title)}</a>（${esc(prerequisiteNames[prior.status])}）`).join('、')}</p>`:''}
   </div></li>`).join('')}</ol></section>`).join(''):'<p>没有符合筛选条件的工程练习。</p>';
 }

 stage.onchange=render;
 status.onchange=render;
 exportButton.onclick=()=>{if(report)download(report,'devlabs-engineering-route.json');};
 return {
  show(data){
   if(!data)return;
   if(!report)for(const item of data.groups)stage.append(new Option(item.title,item.id));
   report=data;
   exportButton.disabled=false;
   render();
  },
  fail(error){message.textContent=error.message;}
 };
}
