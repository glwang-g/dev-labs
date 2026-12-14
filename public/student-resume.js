function routeResume(route) {
 const exam=route?.exam;
 if(exam&&!exam.finished){
  const title=exam.purpose==='delayed'?'延迟复测':exam.target==='stage'?`${exam.stage} 综合考核`:'单元独立考核';
  return {view:'route',title,examId:exam.id,action:exam.paused?'恢复原考核':'继续考核',
   detail:`已作答 ${exam.index}/${exam.total} 题。${exam.draftSaved?'当前题草稿已同步。':'继续后会打开原题。'}`};
 }
 const lab=route?.labs?.find(item=>item.id===route.lab?.id&&item.inProgress)||route?.labs?.find(item=>item.inProgress);
 if(!lab)return null;
 const current=lab.id===route.lab.id?route.lab:null;
 const saved=current&&(current.draft||Object.keys(current.projectDrafts||{}).length);
 const failed=current?.lastResult?.questionId===route.question?.id&&current?.lastResult?.passed===false;
 return {view:'route',labId:lab.id,title:lab.title,action:'继续原题',
  detail:current?.entry.status==='active'?'入口诊断进行中。':failed?'上次检查有未通过项，可以从原结果继续。':saved?'已保留草稿，继续编辑或运行检查。':'已保留练习现场。'};
}

function clubResume(project) {
 if(!project)return null;
 const {step}=project;
 if(step===3){
  if(project.challenge?.passedAt)return null;
  return {view:'club',anchor:'club-challenge',title:'社团报名 · 候补者主动取消',
   action:project.challenge?'继续独立挑战':'开始独立挑战',
   detail:project.challenge?'交付已完成，继续验证取消候补的新规则。':'项目已交付，接下来用一个新场景验证。'};
 }
 if(step===0&&!project.signupPreviewed&&!project.codeEdited&&!project.observations?.length)return null;
 const titles=['修好最后一个名额','取消报名后递补','交付可复查的改动'];
 const next=[
  project.result?.passed?'报名检查已通过，可以继续下一关。':project.signupPreviewed?'对照上次报名结果，修改规则后重新检查。':'已保存报名规则草稿，可以继续编辑或运行检查。',
  project.result?.passed?'递补回归已通过，可以进入交付。':project.regression?'已保留递补反例，修复后运行正式检查。':'先填写取消情景并试运行反例。',
  project.result?.passed?'回归已通过，补全复查步骤后交付。':'运行回归，查看 Git 差异并填写交付说明。'
 ];
 return {view:'club',anchor:'club-task-title',title:`社团报名 · ${titles[step]}`,action:'继续社团项目',detail:next[step]};
}

export function studentResume(state,{trial=false,lastView}={}) {
 const club=clubResume(state.clubProject);
 if(trial)return club;
 const route=routeResume(state.route);
 if(route?.examId)return route;
 const project=state.projectJourney?.find(item=>item.id!=='club'&&item.status==='started'&&(item.view||item.id)===lastView)
  ||state.projectJourney?.find(item=>item.id!=='club'&&item.status==='started');
 const engineering=project?{view:project.view||project.id,assessment:project.kind==='assessment'?project.phase:null,title:project.title,
  action:'继续工程练习',detail:'继续已开始的项目，回到当前草稿和最近的验收。'}:null;
 const candidates=[route,club,state.rustPiResume,engineering].filter(Boolean);
 return candidates.find(item=>item.view===lastView)||candidates[0]||null;
}
