import {apiFetch} from './account-api.js';

const formatDate=new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short'});

export function projectDueText(dueAt,status,now=Date.now()) {
  const due=Date.parse(dueAt);
  if (!Number.isFinite(due)) return '';
  const date=formatDate.format(due);
  const remaining=due-now;
  if (status==='available'&&remaining<=0) return '已到期 · '+date;
  if (status!=='scheduled') return '开放时间 '+date;
  if (remaining<=0) return '开放时间 '+date+' · 等待服务确认';
  const distance=remaining>=86400000?'约 '+Math.ceil(remaining/86400000)+' 天后':
    remaining>=3600000?'约 '+Math.ceil(remaining/3600000)+' 小时后':'不到 1 小时';
  return '开放时间 '+date+' · '+distance;
}

export function watchProjectDates(nextDue,refresh) {
  let timer,disposed=false,refreshing=false;
  function schedule() {
    clearTimeout(timer);
    if (disposed||document.hidden) return;
    const due=Date.parse(nextDue());
    if (!Number.isFinite(due)) return;
    const remaining=due-Date.now();
    timer=setTimeout(update,remaining>0?Math.min(remaining+100,60000):30000);
  }
  async function update() {
    if (disposed||document.hidden||refreshing) return;
    refreshing=true;
    try {await refresh();}
    finally {refreshing=false;schedule();}
  }
  document.addEventListener('visibilitychange',update);
  schedule();
  return {
    schedule,
    dispose() {disposed=true;clearTimeout(timer);document.removeEventListener('visibilitychange',update);}
  };
}

export async function readProjectProgress() {
  const response=await apiFetch('/api/project-evidence?progress=1');
  const report=await response.json();
  if (!response.ok) throw new Error(report.error||'未能读取工程进度。');
  return report;
}

export async function downloadProjectProgress() {
  const report=await readProjectProgress();
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download='devlabs-engineering-progress.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
