import {practiceCatalog} from './practice-journey.mjs';
import {practiceRunEntries} from './practice-run-journal.mjs';

export const practiceCapabilities=[
 {id:'runtime-config',title:'运行配置与实例隔离',rules:{
  'order-launch':['configuration-before-storage','http-instances','http-reload']
 }},
 {id:'api-compatibility',title:'API 契约兼容',rules:{
  'order-api':['legacy-list','legacy-summary','page-filter-first','read-updated-summary']
 }},
 {id:'recoverable-storage',title:'持久化迁移与恢复',rules:{
  'order-file':['atomic-migration','reject-stale-recovery','recover-http'],
  'order-lifecycle':['persisted-pair','restart-audit'],
  'order-reconciliation':['invalid-preserves-report','restart-report'],
  'order-outbox':['restart-delivery']
 }},
 {id:'operational-diagnosis',title:'故障诊断与就绪判断',rules:{
  'order-trace':['trace-outcomes','health-versus-ready','readiness-recovery','lookup-trace']
 }},
 {id:'write-consistency',title:'重试与并发写入一致性',rules:{
  'order-write':['same-key-replay','key-conflict','no-lost-writes','restart-replay'],
  'order-lifecycle':['stale-version','parallel-version'],
  'order-batch':['atomic-commit','no-partial-write','overlapping-batches'],
  'inventory-rust':['inventory-atomic','inventory-identity','inventory-release'],
  'order-outbox':['event-identity','event-version','retry-backoff','order-sequence','receiver-dedupe']
 }},
 {id:'audit-integrity',title:'审计关联与历史重建',rules:{
  'order-trace':['trace-id','trace-fields'],
  'order-lifecycle':['audit-rebuild','corrupt-audit','retention-audit'],
  'order-batch':['restart-audit'],
  'order-reconciliation':['stable-report','snapshot-binding']
 }}
];

const modes=['training','assessment','retention'];
const ruleKey=(track,rule)=>track+':'+rule;

function revisionMatches(first,second){
 if(first.revision&&second.revision)return first.revision===second.revision;
 return Boolean(first.committed&&second.committed&&first.commit&&first.commit===second.commit);
}

function relevant(entry,rules){
 return entry.checks.some(check=>rules.includes(check.rule)&&check.status==='passed');
}

function retentionEvidence(track,rules,entries,progress){
 const assessment=entries.find(entry=>entry.track===track&&entry.mode==='assessment'&&
  entry.status==='passed'&&entry.committed&&relevant(entry,rules));
 if(!assessment)return null;
 const candidate=entries.find(entry=>entry.track===track&&entry.mode==='retention'&&entry.committed&&
  Date.parse(entry.at)>=Date.parse(assessment.at)&&revisionMatches(assessment,entry));
 const dueAt=progress?.dueAt??null;
 const status=candidate?.status==='passed'?(relevant(candidate,rules)?'observed':'unobserved'):
  candidate?.status==='failed'?'failed':progress?.available?'available':dueAt?'scheduled':'unknown';
 return {track,assessmentId:assessment.id,retentionId:candidate?.id??null,dueAt,status};
}

export function practiceCapabilityEvidence(entries,{unavailable=[],progress={}}={}){
 const newest=[...entries].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||a.id.localeCompare(b.id));
 const observations=new Map(modes.map(mode=>[mode,new Map()]));
 for(const entry of newest){
  const phase=observations.get(entry.mode);
  if(!phase||entry.status==='interrupted')continue;
  for(const check of entry.checks){
   const key=ruleKey(entry.track,check.rule);
   const latest=phase.get(key);
   if(latest){
    if(latest.status==='failed'&&check.status==='passed'&&!latest.previousPassingRunId){
     latest.previousPassingRunId=entry.id;
    }
    continue;
   }
   phase.set(key,{
    track:entry.track,rule:check.rule,status:check.status,at:entry.at,
    lab:entry.lab??null,runId:entry.id,runStatus:entry.status,commit:entry.committed?entry.commit:null
   });
  }
 }
 return practiceCapabilities.map(({id,title,rules})=>{
  const tracks=Object.keys(rules);
  const unreadableTracks=unavailable.filter(track=>tracks.includes(track));
  const expected=Object.entries(rules).flatMap(([track,ids])=>ids.map(rule=>ruleKey(track,rule)));
  const phases=Object.fromEntries(modes.map(mode=>{
   const phase=observations.get(mode);
   const evidence=expected.map(key=>phase.get(key)).filter(Boolean);
   return [mode,{observed:evidence.length,passed:evidence.filter(check=>check.status==='passed').length,
    failed:evidence.filter(check=>check.status==='failed').length,
    interrupted:newest.filter(entry=>entry.mode===mode&&tracks.includes(entry.track)&&entry.status==='interrupted').length,
    missingDetail:newest.filter(entry=>entry.mode===mode&&tracks.includes(entry.track)&&
     entry.status!=='interrupted'&&!entry.checks.length).length,
    evidence}];
  }));
  const retention=Object.entries(rules).map(([track,ids])=>retentionEvidence(track,ids,newest,progress[track])).filter(Boolean);
  return {id,title,tracks,unreadableTracks,phases,retention};
 });
}

export async function collectPracticeCapabilityEvidence(read){
 const tracks=Object.keys(practiceCatalog);
 const results=await Promise.allSettled(tracks.map(async track=>{
  const {records=[],issues=[],dueAt,available}=await read(track);
  return {entries:practiceRunEntries(track,records),unreadableReceipts:issues.length,dueAt,available};
 }));
 const progress={},unavailable=[],incomplete=[],entries=[];
 for(const [index,result] of results.entries()){
  const track=tracks[index];
  if(result.status==='rejected'){
   unavailable.push(track);
   continue;
  }
  const {entries:observed,unreadableReceipts,dueAt,available}=result.value;
  if(unreadableReceipts)incomplete.push({track,count:unreadableReceipts});
  progress[track]={dueAt,available};
  entries.push(...observed);
 }
 return {
  format:'devlabs-engineering-capabilities-1',
  tracks:tracks.map(id=>({id,title:practiceCatalog[id].title})),
  unavailable,capabilities:practiceCapabilityEvidence(entries,{unavailable,progress}),
  ...(incomplete.length?{incomplete}:{})
 };
}
