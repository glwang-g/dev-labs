import {effectiveStatus} from './evaluation-service.mjs';
import {units} from './route-catalog.mjs';
import {visibleRouteAttempts} from './teaching-service.mjs';

const categories=new Set(['training','diagnostic','teacher-practice','retention-practice','assessment']);
const states=new Set(['passed','failed','unassessed','review-passed','unknown']);
const unitsById=new Map(units.map(unit=>[unit.id,{id:unit.id,title:unit.title,stage:unit.stage}]));
const timestamp=value=>value?Date.parse(value):Number.NEGATIVE_INFINITY;
const chronological=(a,b)=>timestamp(b.at)-timestamp(a.at)||a.id.localeCompare(b.id);
const pageSize=12;

function journalEntry(attempt) {
  const {id,question,mode,assessmentPurpose,unitId}=attempt;
  const unit=unitsById.get(unitId);
  const category=mode==='assessment'&&assessmentPurpose==='delayed'?'retention':categories.has(mode)?mode:'unknown';
  const status=attempt.status||attempt.reviewOutcome||typeof attempt.passed==='boolean'?effectiveStatus(attempt):'unknown';
  return {id,category,unitId:unit?.id??null,stage:unit?.stage??null,
   at:Number.isFinite(Date.parse(attempt.at))?attempt.at:null,
   concept:typeof question?.concept==='string'?question.concept:null,
   status:states.has(status)?status:'unknown',originalStatus:states.has(attempt.status)?attempt.status:null,
   reviewOutcome:['confirmed','needs-practice'].includes(attempt.reviewOutcome)?attempt.reviewOutcome:null,
   checks:Array.isArray(attempt.checks)?{total:attempt.checks.length,passed:attempt.checks.filter(check=>check.passed).length}:null};
}

function details(attempt,state) {
 const {brief,kind,options}=attempt.question||{};
 const review=(state.teaching?.evaluations||[]).find(item=>item.attemptId===attempt.id&&item.status==='resolved');
 return {entry:journalEntry(attempt),brief,kind,options,
  code:attempt.code??null,answer:attempt.answer??null,output:attempt.output??null,
  projectSnapshot:attempt.projectSnapshot??null,error:attempt.error??null,diagnostic:attempt.diagnostic??null,
  checks:attempt.checks?.map(({name,input,actual,expected,passed,status,detail,error})=>
   ({name,input,actual,expected,passed,status,detail,error}))??null,
  review:review?{at:review.finishedAt,note:review.note}:null};
}

function afterKey(cursor) {
 if (!cursor) return null;
 try {
  if (cursor.length>400||!/^[a-zA-Z0-9_-]+$/.test(cursor)) throw new Error();
  const [at,id]=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));
  if ((at!==null&&!Number.isFinite(Date.parse(at)))||typeof id!=='string'||!id||id.length>200) throw new Error();
  return {at,id};
 } catch {throw new Error('分页位置已失效，请重新查询。');}
}

export function routeJournal(state,query=new URLSearchParams()) {
 const attempts=visibleRouteAttempts(state.route).filter(attempt=>typeof attempt.id==='string'&&attempt.id);
 const selected=(ids,maximum)=>{
  if(!ids.length||ids.length>maximum||new Set(ids).size!==ids.length)throw new Error('请选择有效的学习记录。');
  return ids.map(id=>{
   const found=attempts.find(attempt=>attempt.id===id);
   if(!found)throw new Error('找不到这条已结束的学习记录。');
   return found;
  });
 };
 if (query.has('record')) return {record:details(selected(query.getAll('record'),1)[0],state)};
 if (query.has('compare')) {
  const inputs=query.getAll('compare');
  if(inputs.length!==2)throw new Error('请选择两条不同的记录。');
  return {records:selected(inputs,2).map(item=>details(item,state))};
 }
 if (query.has('export')) {
  const entries=selected(query.getAll('export'),30).map(attempt=>{
   const {unitId,stage,category,status,originalStatus,reviewOutcome,checks}=journalEntry(attempt);
   return {unitId,stage,category,status,originalStatus,reviewOutcome,checks};
  });
  return {format:'devlabs-route-journal-summary-1',entries};
 }
 const [unit,category,status,from,until]=['unit','category','status','from','until'].map(key=>query.get(key)||'');
 const lower=from?Date.parse(from):Number.NEGATIVE_INFINITY;
 const upper=until?Date.parse(until):Number.POSITIVE_INFINITY;
 if ((unit&&!unitsById.has(unit))||(category&&!categories.has(category)&&!['retention','unknown'].includes(category))||
     (status&&!states.has(status))||!(lower<upper)) throw new Error('筛选条件无效，请检查单元、结果和日期范围。');
 const filtered=attempts.map(journalEntry).filter(entry=>(!unit||entry.unitId===unit)&&(!category||entry.category===category)&&
  (!status||entry.status===status)&&(!from&&!until||entry.at&&timestamp(entry.at)>=lower&&timestamp(entry.at)<upper))
  .sort(chronological);
 const key=afterKey(query.get('cursor'));
 const remaining=key?filtered.filter(entry=>chronological(entry,key)>0):filtered;
 const entries=remaining.slice(0,pageSize),last=entries.at(-1);
 const nextCursor=remaining.length>pageSize?Buffer.from(JSON.stringify([last.at,last.id])).toString('base64url'):null;
 const exam=state.route?.exam;
 const active=exam&&!exam.finished?{index:exam.index??null,total:exam.questions?.length??null,paused:Boolean(exam.paused)}:null;
 return {units:[...unitsById.values()],entries,total:filtered.length,nextCursor,active};
}
