import {inventoryRetestStatus} from './inventory-retest.mjs';
import {inventoryPortStatus} from './inventory-port.mjs';
import {portChallengeProgress} from './inventory-port-challenge.mjs';

function project(id,title,progress,requirement,unlocked=true) {
  return {id,title,requirement,status:progress?.commit?'completed':progress?'started':unlocked?'available':'locked',
    commit:progress?.commit||null};
}

export function projectJourney(state,now=Date.now()) {
  const {clubProject,inventoryProject,inventoryRepair}=state;
  const club=project('club','社团报名项目',clubProject,null);
  if (clubProject?.step===3) club.status='completed';
  const retest=inventoryRetestStatus(state,now);
  const port=inventoryPortStatus(state);
  const challenge=portChallengeProgress(state.inventoryPort||{},now);
  const assessment=(phase,title,requirement)=>{
    const status=challenge.state[phase];
    return {id:'inventory-port-'+phase,view:'inventory-port',kind:'assessment',phase,title,requirement,
      status:{passed:'completed',waiting:'scheduled'}[status]||status,
      ...(phase==='delayed'&&challenge.due?{dueAt:challenge.due}:{})};
  };
  return [
    club,
    project('inventory','库存迁移任务',inventoryProject,'交付社团报名项目后开放。',clubProject?.step===3),
    project('inventory-repair','工程故障排查',inventoryRepair,'交付库存迁移任务后开放。',Boolean(inventoryProject?.commit)),
    {id:'inventory-retest',title:'库存延迟复测',status:retest?.status||'locked',commit:retest?.commit||null,
      dueAt:retest?.dueAt||null,requirement:'首次交付库存迁移任务七天后开放。'},
    {id:'inventory-port',title:'Python 库存迁移',status:port?.status||'locked',commit:port?.commit||null,
      requirement:'完成网页库存复测，取得 JavaScript 对照提交。'},
    assessment('transfer','库存反例独立迁移','完成 Python 库存迁移交付后开放。'),
    assessment('delayed','库存反例延迟复测','独立迁移通过七天后开放。')
  ];
}

export function nextProjectStep(projects) {
  return projects.find(project=>project.kind==='assessment'&&project.status==='started')||
    projects.find(project=>project.status==='started')||
    projects.find(project=>project.status==='available')||
    projects.filter(project=>project.status==='scheduled'&&Number.isFinite(Date.parse(project.dueAt)))
      .sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt))[0]||null;
}
