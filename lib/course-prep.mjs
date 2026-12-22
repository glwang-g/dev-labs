import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {completeAi,readAiProvider} from './ai-provider.mjs';

export const coursePrepRoles=['practice','transfer','remediation'];
const skillVersion='course-prep-v3';
const skill=await readFile(new URL('./'+skillVersion+'.md',import.meta.url),'utf8');
const normalize = value=>value.toLowerCase().replace(/\s|[\p{P}\p{S}]/gu,'');
const invalid = ()=>Object.assign(new Error('AI 没有返回完整、可验收的备课方案。请重试或缩小学习目标。'),{status:502});

function field(value,max,required=true) {
  if(typeof value!=='string')throw invalid();
  const content=value.trim();
  if(content.length>max || (required&&!content))throw invalid();
  return content;
}

function candidateFrom(item,concept) {
  if(!item||typeof item!=='object')throw invalid();
  const candidate={id:randomUUID(),skillVersion,concept,title:field(item.title,100),
    comparison:field(item.comparison,80),
    scenario:field(item.scenario,150),goal:field(item.goal,240),misconception:field(item.misconception,240),
    needsReview:field(item.needsReview??'',500,false)};
  for(const role of coursePrepRoles){
    const task=item[role];
    if(!task || typeof task !== 'object')throw invalid();
    candidate[role]={title:field(task.title,100),
      instructions:field(task.instructions,1200),acceptance:field(task.acceptance,500)};
  }
  return candidate;
}

export async function generateCoursePrep({concept,brief,count},complete) {
  if(!complete){
    const provider=await readAiProvider();
    if(!provider)throw Object.assign(new Error('尚未配置 AI。请在本机 .env.local 填写 DEEPSEEK_API_KEY。'),{status:503});
    complete=async messages=>completeAi(provider,messages,{maxTokens:5600,responseFormat:{type:'json_object'}});
  }
  let raw;
  try {
    const answer=await complete([{role:'system',content:skill},{role:'user',content:JSON.stringify({
      concept,brief,count
    })}]);
    raw=JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
  } catch {
    throw Object.assign(new Error('未能生成备课候选。请检查 AI 配置或稍后重试。'),{status:502});
  }
  if(!Array.isArray(raw?.candidates)||raw.candidates.length!==count)throw invalid();
  const used=new Set();
  const comparisons=new Set();
  return raw.candidates.map(item=>{
    const candidate=candidateFrom(item,concept);
    const scenario=normalize(candidate.scenario);
    const comparison=normalize(candidate.comparison);
    if(!scenario||used.has(scenario)||!comparison||comparisons.has(comparison))throw invalid();
    used.add(scenario);
    comparisons.add(comparison);
    return candidate;
  });
}
