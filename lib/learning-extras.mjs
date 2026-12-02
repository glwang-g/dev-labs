import {starterExercises} from './curriculum.mjs';
import {clubRetestStatus} from './club-challenge.mjs';
import {visibleEvaluations} from './teaching-service.mjs';

export async function starterPractice(state,body,evaluate) {
  const history=state.starterHistory||[];
  if (body.action==='open') return {exercises:starterExercises,history:history.slice(-12)};
  if (body.action!=='run'||!starterExercises.some(exercise=>exercise.id===body.exercise)) throw new Error('请选择基础练习。');
  const code=body.code, prediction=String(body.prediction??'').trim();
  if (typeof code!=='string'||!code.trim()||code.length>4000||!prediction||prediction.length>400) {
    throw new Error('请先填写预测，并保留 1 至 4000 字符的代码。');
  }
  const result=await evaluate({kind:'predict',starter:code,expected:prediction},{prediction});
  const attempt={exercise:body.exercise,code,prediction,output:result.output,predictionMatched:result.passed,
    error:result.diagnostic?.title||result.error?.slice(0,300),at:new Date().toISOString()};
  (state.starterHistory||=[]).push(attempt);
  return {exercises:starterExercises,history:state.starterHistory.slice(-12)};
}

export function followupEntries(state) {
  if (!state) return [];
  const entries=(state.teaching?.assignments||[]).filter(a=>a.status==='awaiting-review')
    .map(a=>({kind:'practice-review',id:a.id,unitId:a.unitId,label:a.concept,at:a.reviews?.at(-1)?.at||a.createdAt}));
  const evaluations=visibleEvaluations(state).filter(item=>item.status==='pending');
  for (const item of evaluations) {
    entries.push({kind:'evaluation-review',id:item.id,unitId:item.unitId,label:item.concept||item.unitTitle,at:item.at});
  }
  const project=state.clubProject;
  const revision=project?.codeReviewRevisions?.at(-1);
  const currentCommit=revision?.commit||project?.commit;
  if (currentCommit&&!project.teacherDeliveryReview?.commit?.startsWith(currentCommit)) {
    entries.push({kind:'delivery-review',id:currentCommit,label:revision?'社团项目修订交付':'社团项目交付',at:revision?.at||project.deliveredAt});
  }
  const retest=clubRetestStatus(project?.challenge);
  if (['available','started'].includes(retest?.status)) entries.push({kind:'retest',id:retest.dueAt,label:'社团延迟复测',at:retest.dueAt});
  return entries;
}

export function portfolioItems(state) {
  const club=state.clubProject;
  const port=state.inventoryPort;
  const retest=state.inventoryRetest;
  return [
    club?.commit&&{id:'club',track:'社团报名项目',kind:'training',title:'社团活动报名与候补',commit:club.commit,
      problem:'最后一个名额和取消后的候补递补有误。',change:'提交包含报名、递补改动和已确认的反例。',
      verification:'运行报名和取消回归，在独立目录复查交付提交。'},
    state.inventoryProject?.commit&&{id:'inventory',track:'库存迁移任务',kind:'training',title:'库存预留与撤销',commit:state.inventoryProject.commit,
      problem:'多商品预留可能遇到缺货和重复请求。',change:'提交包含库存预留、撤销和重复请求处理。',
      verification:'验证真实 HTTP 请求、库存变化及 Git 提交。'},
    state.inventoryRepair?.commit&&{id:'repair',track:'工程故障排查',kind:'training',title:'工程排查 · 重复撤销',commit:state.inventoryRepair.commit,
      problem:'重复撤销导致库存多加。',change:'提交包含修订后的撤销逻辑及新增回归用例。',
      verification:'运行原回归和学员新增的重复撤销用例。'},
    retest?.commit&&{id:'inventory-retest',track:'库存延迟复测',kind:'independent',title:'库存延迟复测 · 缺货后无法重试',
      commit:retest.commit,problem:'修复缺货后同一编号无法重试。',
      change:'提交包含库存修复与学员自建反例。',
      verification:'基线复现、反例复查、重试契约与原 HTTP 回归均通过。'},
    ...(retest?.revisions||[]).map((item,index)=>({id:'inventory-revision-'+item.commit,track:'库存延迟复测',
      kind:'revision',title:'库存延迟复测 · 修订 '+(index+1),commit:item.commit,
      problem:'基于原交付修订库存复测实现或回归用例。',change:'上一个交付提交 '+item.parent+'。',
      verification:'修订重新通过基线复现、反例复查、重试契约与原 HTTP 回归。'})),
    port?.commit&&{id:'inventory-port',track:'Python 库存迁移',kind:'migration',title:'库存跨栈迁移 · JavaScript → Python',commit:port.commit,
      problem:'将库存预留、请求重试和撤销规则迁移到 Python。',
      change:'Python 多文件工程，JavaScript 对照提交 '+port.sourceCommit+'。',
      verification:'同一组真实 HTTP 操作在两种实现中均符合契约，响应与库存状态一致。'}
  ].filter(Boolean);
}
