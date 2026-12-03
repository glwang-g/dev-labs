import {conceptFor,makeQuestion,units} from './route-catalog.mjs';
import {failedSkills} from './remediation.mjs';

const day=86400000;
const revisions={values:1,aggregate:2,validation:2,debug:2};

export function unitRetention(route,unitId,clock=Date.now()) {
 if (!Object.hasOwn(revisions,unitId)) return null;
 const qualification=(route.assessments||[]).find(exam=>exam.target==='unit'&&exam.unitId===unitId&&
  !exam.legacyContent&&exam.purpose!=='delayed'&&(exam.passed||exam.reviewPassed)&&
  (exam.verificationRevision??(unitId==='debug'?2:1))>=revisions[unitId]&&Number.isFinite(Date.parse(exam.finishedAt)));
 if (!qualification) return null;
 const recent=route.retention?.[unitId];
 const last=recent&&Number.isFinite(Date.parse(recent.at))?recent:null;
 const start=Date.parse(last?.at||qualification.finishedAt);
 const due=start+(last&&!last.passed?day:7*day);
 const pending=last?.status==='unassessed';
 const practice=route.retentionPractice?.[unitId];
 const targets=(last?.targetKeys||[]).map(key=>({key,label:conceptFor(unitId,variantOf(key)),
  completed:Boolean(practice?.attempts?.some(item=>item.examId===last.examId&&item.key===key&&item.passed))}));
 return {qualificationId:qualification.id,dueAt:pending?null:new Date(due).toISOString(),available:!pending&&clock>=due,last,targets};
}
const variantOf=key=>Number(key.split(':')[1]);

export function updateRetention(route,exam,attempts) {
 const failed=attempts.filter(item=>(item.status==='failed'&&item.reviewOutcome!=='confirmed')||item.reviewOutcome==='needs-practice');
 const targetKeys=[...new Set(failed.flatMap(item=>failedSkills(item.question,item.checks)))];
 const status=exam.reviewPassed?'passed':exam.reviewOutcome==='needs-practice'?'failed':exam.status;
 (route.retention||={})[exam.unitId]={at:exam.finishedAt,examId:exam.id,passed:status==='passed',
  status,weak:exam.weak||[],targetKeys};
}

export function openRetentionPractice(route,unitId,key) {
 const plan=unitRetention(route,unitId);
 const target=plan?.targets.find(item=>item.key===key&&!item.completed);
 if(!target)throw new Error('请选择本单元尚未完成的复测补练。');
 const practice=(route.retentionPractice||={})[unitId]||={attempts:[]};
 if(practice.current?.examId!==plan.last.examId||practice.current?.key!==key){
  const question=makeQuestion(unitId,variantOf(key),'train');
  practice.current={examId:plan.last.examId,key,question:{...question,retentionFor:plan.last.examId}};
  practice.last=null;
 }
 return practice.current;
}

export function retentionPracticeView(route) {
 const practice=route.retentionPractice?.[route.selected];
 const current=practice?.current;
 if(current?.examId!==route.retention?.[route.selected]?.examId)return null;
 const q=current?.question;
 return q?{examId:current.examId,key:current.key,question:{id:q.id,brief:q.brief,kind:q.kind,code:q.starter,
  options:q.options},last:practice.last}:null;
}

export function recordRetentionPractice(route,attempt) {
 const practice=route.retentionPractice[attempt.unitId];
 const {examId,key}=practice.current;
 const item={id:attempt.id,at:attempt.at,examId,key,passed:attempt.passed};
 practice.attempts.push(item);
 practice.last={...item,error:attempt.error||null,answer:attempt.answer,code:attempt.code,
  checks:attempt.checks.map(check=>({name:check.name,passed:check.passed}))};
 if(attempt.passed)delete practice.current;
}

export function retentionHistory(route) {
 return (route.assessments||[]).filter(item=>item.purpose==='delayed').map(item=>({
  id:item.id,unitId:item.unitId,title:units.find(unit=>unit.id===item.unitId)?.title,finishedAt:item.finishedAt,
  status:item.reviewPassed?'passed':item.reviewOutcome==='needs-practice'?'failed':item.status||(item.passed?'passed':'failed')
 }));
}
