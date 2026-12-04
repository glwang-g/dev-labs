import {runLocalCommand} from './local-command.mjs';

const version=/^\d+(?:\.\d+){1,4}(?:[.-][a-zA-Z0-9.+-]{1,24})?$/;
const digest=/^[a-f0-9]{64}$/;
const versionText=value=>typeof value==='string'&&value.length<=48&&version.test(value)?value:null;
const fields=['node','git','ruleset'];

export function publicPracticeEnvironment(value){
 if(value?.format!=='devlabs-practice-environment-1')return null;
 const node=versionText(value.node),git=versionText(value.git);
 const ruleset=typeof value.ruleset==='string'&&digest.test(value.ruleset)?value.ruleset:null;
 return {format:'devlabs-practice-environment-1',node,git,ruleset};
}

export async function inspectPracticeEnvironment({command=runLocalCommand,node=process.versions.node,ruleset=null}={}){
 const result=await command('git',['--version'],{timeout:2500}).catch(()=>null);
 const git=result?.code===0&&typeof result.output==='string'?
  /^git version ([^\s]+)(?: [^\r\n]+)?$/m.exec(result.output)?.[1]:null;
 return publicPracticeEnvironment({format:'devlabs-practice-environment-1',node,git,ruleset});
}

export function comparePracticeEnvironment(before,after){
 const baseline=publicPracticeEnvironment(before);
 const current=publicPracticeEnvironment(after);
 return fields.map(field=>{
  const previous=baseline?.[field]??null;
  const next=current?.[field]??null;
  return {field,before:previous,after:next,status:previous===null||next===null?'unrecorded':previous===next?'same':'changed'};
 });
}
