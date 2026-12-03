import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {nextProjectStep,projectJourney} from './project-journey.mjs';
import {portSamples} from './inventory-port-cases.mjs';
import {publicPortRuns} from './inventory-port-debug.mjs';
import {portChallengeAttempts} from './inventory-port-challenge.mjs';
import {buildDeliveryPackage} from './project-delivery-package.mjs';

const repositories={club:'club-signup',inventory:'inventory-transfer','inventory-repair':'inventory-repair',
  'inventory-retest':'inventory-retest','inventory-port':'inventory-port'};
const reference=/^[0-9a-f]{7,64}$/;
const outcome=passed=>passed===true?'passed':passed===false?'failed':'unavailable';
const validTime=value=>Number.isFinite(Date.parse(value))?value:null;
const exactCommit=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export function projectEvidence(state,now=Date.now()) {
  const projects=projectJourney(state,now);
  const events=new Map();
  function add(project,kind,source,details={}) {
    const identity=JSON.stringify([project,kind,source.id,source.at,source.commit,source.revision,source.scope]);
    const id=createHash('sha256').update(identity).digest('hex').slice(0,24);
    const event={id,project,kind,at:validTime(source.at),result:source.result??outcome(source.passed),
      commit:source.commit||null,...details};
    events.set(id,event);
  }
  function displayChecks(checks=[]) {
    return checks.map(item=>({title:item.label||item.title,result:item.outcome||
      (item.js==='unavailable'||item.python==='unavailable'?'unavailable':
        outcome(item.passed??(item.js==='passed'&&item.python==='passed'&&item.parity)))}));
  }
  function delivery(project,commit,at,{sourceCommit,baseline,checks}={}) {
    if (commit) add(project,'delivery',{commit,at,passed:true},{sourceCommit,baseline,checks:displayChecks(checks)});
  }
  function attempts(project,list,commit) {
    for (const attempt of list||[]) {
      if (attempt.action==='sample') continue;
      const state=attempt.deliveryError?'unavailable':
        attempt.checks?.some(check=>check.outcome==='unavailable'||check.js==='unavailable'||check.python==='unavailable')?
          'unavailable':outcome(attempt.passed);
      add(project,'check',{...attempt,result:state,commit,scope:attempt.action},
        {checks:displayChecks(attempt.checks)});
    }
  }

  const {clubProject:club,inventoryProject:inventory,inventoryRepair:repair,inventoryRetest:retest,inventoryPort:port}=state;
  const firstReview=club?.originalDeliveryReview||club?.deliveryReview;
  delivery('club',club?.commit,club?.deliveredAt,{checks:firstReview?.passed&&club?.commit&&
    firstReview.commit?.startsWith(club.commit)?[{label:'独立目录 Git 交付检查',passed:true}]:[]});
  for (const entry of club?.observations||[]) {
    if (!['signup','validate','deliver'].includes(entry.action)||!['passed','failed'].includes(entry.outcome)) continue;
    add('club','check',{at:entry.at,result:entry.outcome,scope:entry.action});
  }
  for (const receipt of club?.teacherDeliveryReviews||[club?.teacherDeliveryReview].filter(Boolean)) {
    add('club','recheck',{...receipt,passed:receipt.passed??true});
  }
  for (const revision of club?.codeReviewRevisions||[]) {
    add('club','revision',{...revision,passed:true},{parent:revision.parent,original:club.commit});
  }
  for (const [id,task] of [['inventory',inventory],['inventory-repair',repair]]) {
    delivery(id,task?.commit,task?.deliveredAt||task?.firstDeliveredAt);
    attempts(id,task?.attempts);
  }
  delivery('inventory-retest',retest?.commit,retest?.completedAt,
    {baseline:retest?.baseline,checks:retest?.attempts?.findLast(item=>item.action==='deliver'&&item.passed)?.checks});
  attempts('inventory-retest',retest?.attempts);
  for (const revision of retest?.revisions||[]) {
    add('inventory-retest','revision',{...revision,at:revision.completedAt,passed:true},
      {parent:revision.parent,original:retest.commit,baseline:retest.baseline,
        checks:displayChecks(revision.attempts?.findLast(item=>item.action==='deliver'&&item.passed)?.checks)});
    attempts('inventory-retest',revision.attempts,revision.commit);
  }
  for (const receipt of retest?.receipts||[]) {
    add('inventory-retest','recheck',receipt,{checks:displayChecks(receipt.checks)});
  }
  delivery('inventory-port',port?.commit,port?.completedAt,{sourceCommit:port?.sourceCommit,
    checks:port?.attempts?.findLast(item=>item.action==='deliver'&&item.passed)?.checks});
  attempts('inventory-port',port?.attempts);
  if (port) for (const run of publicPortRuns(port,portSamples)) {
    const result=run.diagnostics?.js||run.diagnostics?.python?'unavailable':outcome(run.passed);
    add('inventory-port','run',{...run,result},{runId:run.id,runKind:run.kind});
  }
  for (const record of port?.coverageRuns||[]) {
    const result={matched:'recorded',incorrect:'failed',conflict:'unavailable'}[record.reference?.status]||'unavailable';
    const checks=(record.results||[]).map(row=>({title:row.title,result:{
      detected:'detected',missed:'missed'
    }[row.status]||'unavailable'}));
    add('inventory-port','coverage',{id:record.id,at:record.at,result},{checks,
      version:record.scenario?.version,detected:checks.filter(row=>row.result==='detected').length,
      evaluated:checks.filter(row=>row.result!=='unavailable').length});
  }
  if (port) for (const attempt of portChallengeAttempts(port)) {
    if (!['transfer','delayed'].includes(attempt.phase)||!['passed','failed','ended'].includes(attempt.status)) continue;
    const checks=[
      ['workflow','状态链'],['prediction','预测'],['distinguishes','区分缺陷']
    ].filter(([key])=>typeof attempt.checks?.[key]==='boolean')
      .map(([key,title])=>({title,result:outcome(attempt.checks[key])}));
    add('inventory-port-'+attempt.phase,'assessment',{id:attempt.id,at:attempt.at,result:attempt.status},{checks});
  }
  const sorted=[...events.values()].sort((a,b)=>(b.at||'').localeCompare(a.at||'')||a.id.localeCompare(b.id));
  return {projects,events:sorted,next:nextProjectStep(projects)};
}

export function createProjectEvidence({directory,command,portable=false}) {
  async function repository(project) {
    const target=path.join(directory,repositories[project]);
    try {
      const metadata=await fs.lstat(path.join(target,'.git'));
      return metadata.isDirectory()&&await fs.realpath(target)===target?target:null;
    } catch(error) {
      if (error.code==='ENOENT'||error.code==='ENOTDIR') return null;
      throw error;
    }
  }
  const git=(cwd,args,options)=>command('git',['-c','core.hooksPath=/dev/null',...args],{cwd,...options});
  async function deliveryPlan(event) {
    const candidates=[['delivery',event.project,event.commit],['original',event.project,event.original],
      ['parent',event.project,event.parent],['source','inventory-retest',event.sourceCommit],['baseline',event.project,event.baseline]];
    const refs=await Promise.all(candidates.filter(([, ,ref])=>ref).map(async ([role,project,ref])=>{
      if (!reference.test(ref)) return {role,project,ref,status:'invalid'};
      const cwd=await repository(project);
      if (!cwd) return {role,project,ref,status:'repository-missing'};
      const result=await git(cwd,['rev-parse','--verify',ref+'^{commit}']);
      const commit=result.output.trim();
      if (result.code===0&&exactCommit.test(commit)) return {role,project,ref,commit,status:'available'};
      return {role,project,ref,status:result.code===128?'commit-missing':'unavailable'};
    }));
    return {delivery:event,ready:refs.every(ref=>ref.status==='available'),refs};
  }
  async function integrity(report) {
    const byProject=new Map();
    for (const {project,commit,parent,original,sourceCommit} of report.events) {
      for (const [id,ref] of [[project,commit],[project,parent],[project,original],['inventory-retest',sourceCommit]]) {
        if (!ref) continue;
        if (!byProject.has(id)) byProject.set(id,new Set());
        byProject.get(id).add(ref);
      }
    }
    const groups=await Promise.all([...byProject].map(async ([project,entries])=>{
      const target=await repository(project);
      const refs=[...entries];
      if (!target) return refs.map(commit=>({project,commit,status:'repository-missing'}));
      if (portable) {
        const alternates=await fs.lstat(path.join(target,'.git','objects','info','alternates'))
          .then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
        if (alternates) return refs.map(commit=>({project,commit,status:'external-objects'}));
      }
      const valid=refs.filter(ref=>reference.test(ref));
      const result=valid.length?await git(target,['cat-file','--batch-check=%(objectname) %(objecttype)'],
        {input:valid.map(ref=>ref+'^{commit}').join('\n')+'\n'}):null;
      const rows=result?.code===0?result.output.trimEnd().split('\n'):null;
      return refs.map(commit=>{
        const index=valid.indexOf(commit);
        const line=rows?.[index];
        const available=/^(?:[0-9a-f]{40}|[0-9a-f]{64}) commit$/.test(line||'');
        return {project,commit,status:index<0?'invalid':!line?'unavailable':available?'available':'commit-missing'};
      });
    }));
    return groups.flat();
  }

  return async function read(state,{eventId,verify=false,progress=false,deliveries=false,deliveryId,pack=false}={}) {
    if (progress) {
      const now=Date.now();
      const projects=projectJourney(state,now);
      return {format:'devlabs-engineering-progress-1',generatedAt:new Date(now).toISOString(),
        projects,next:nextProjectStep(projects)};
    }
    const report=projectEvidence(state);
    if (deliveries||deliveryId||pack) {
      const eligible=report.events.filter(event=>['delivery','revision'].includes(event.kind)&&event.commit);
      if (!deliveryId&&!pack) return {deliveries:eligible};
      const delivery=eligible.find(event=>event.id===deliveryId);
      if (!delivery) throw new Error('请选择已登记的交付或修订。');
      const plan=await deliveryPlan(delivery);
      return pack?buildDeliveryPackage(plan,{command,repository}):plan;
    }
    if (verify) return {commits:await integrity(report)};
    if (!eventId) return report;
    const event=report.events.find(item=>item.id===eventId);
    if (!event) throw new Error('找不到这条工程记录。');
    if (event.runId) {
      const run=publicPortRuns(state.inventoryPort,portSamples).find(item=>item.id===event.runId);
      return {event,trace:run&&{scenario:run.scenario,js:run.js,python:run.python}};
    }
    if (!event.commit||!reference.test(event.commit)) return {event};
    const target=await repository(event.project);
    if (!target) return {event,missing:true};
    const commit=await git(target,['rev-parse','--verify',event.commit+'^{commit}']);
    if (commit.code!==0) return {event,missing:true};
    const args=event.original&&reference.test(event.original)?
      ['diff','--no-ext-diff','--no-textconv','--stat',event.original,commit.output.trim(),'--']:
      ['show','--format=','--no-ext-diff','--no-textconv','--stat',commit.output.trim(),'--'];
    const change=await git(target,args);
    const initial=event.kind==='revision'?report.events.find(item=>item.project===event.project&&item.kind==='delivery'&&
      item.commit===event.original):null;
    return {event,initial:initial||null,stats:change.code===0?change.output:null};
  };
}
