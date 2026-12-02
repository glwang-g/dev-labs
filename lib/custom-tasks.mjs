import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

const teacherActions=new Set(['teacher','save','verify','publish','share','copy','assign']);
export const isTeacherTaskAction=action=>teacherActions.has(action);
const timestamp=()=>new Date().toISOString();
const short=(value,max)=>String(value??'').trim().slice(0,max);
const publicTask=({id,title,brief,starter,cases,version,origin})=>({id,title,brief,starter,
  examples:cases.filter(item=>item.example).map(({input,expected})=>({input,expected})),version,origin});

function draftFields(body) {
  const title=short(body.title,100),brief=short(body.brief,2500);
  const starter=short(body.starter,4000),reference=short(body.reference,8000),wrong=short(body.wrong,8000);
  const prompt=short(body.prompt,1500);
  const raw=Array.isArray(body.cases)?body.cases:[];
  if (!title||!brief||!starter||!reference||!wrong||raw.length<2||raw.length>16||
      raw.some(item=>!item||!Number.isSafeInteger(item.input)||!Number.isSafeInteger(item.expected))) {
    throw new Error('填写题意、起始代码、参考解、错误解与 2 至 16 组整数用例。函数名统一为 solve。');
  }
  const cases=raw.map(({input,expected,example})=>({input,expected,example:example===true}));
  if (!cases.some(item=>item.example)||cases.every(item=>item.example)||new Set(cases.map(item=>item.input)).size!==cases.length) {
    throw new Error('输入不得重复，至少保留一个公开示例和一个隐藏用例。');
  }
  return {title,brief,starter,reference,wrong,prompt,cases};
}

export function createCustomTasks(root,evaluate) {
  const filename=path.join(root,'custom-tasks.json');
  let writes=Promise.resolve();
  const hash=fields=>createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  function run(fields,code) {
    return evaluate({kind:'function',fn:'solve',cases:fields.cases.map(({input,expected},index)=>
      ({name:'用例 '+(index+1),args:[input],expected}))},{code});
  }
  const read=()=>fs.readFile(filename,'utf8').then(JSON.parse).catch(error=>{
    if(error.code!=='ENOENT')throw error;
    return {drafts:[],versions:[],assignments:[]};
  });
  function dispatch(actor,body,allowed) {
    const operation=writes.catch(()=>{}).then(async()=>{
      const db=await read();
      const {action}=body;
      if (action==='teacher') return {
        drafts:db.drafts.filter(item=>item.owner===actor),
        versions:db.versions.filter(item=>item.owner===actor).map(({fields,...item})=>({...item,title:fields.title})),
        templates:db.versions.filter(item=>item.sharedAt&&item.owner!==actor).map(({id,version,fields})=>({id,version,title:fields.title})),
        assignments:db.assignments.filter(item=>item.owner===actor&&allowed.includes(item.learner))
          .map(item=>({id:item.id,learner:item.learner,versionId:item.versionId,checks:item.attempts.length,passed:item.attempts.some(a=>a.passed)}))
      };
      if (action==='student') return {tasks:db.assignments.filter(item=>item.learner===actor).map(item=>{
        const version=db.versions.find(v=>v.id===item.versionId);
        return {...publicTask({...version.fields,id:item.id,version:version.version,origin:version.origin}),
          latest:item.attempts.at(-1),checks:item.attempts.length};
      })};
      let result;
      if (action==='save') {
        const fields=draftFields(body);
        const draft=db.drafts.find(d=>d.id===body.id&&d.owner===actor);
        if (body.id&&!draft) throw new Error('找不到自己的题目草稿。');
        result=draft||{id:randomUUID(),owner:actor};
        if (!draft) db.drafts.push(result);
        if (!result.fields||hash(result.fields)!==hash(fields)) delete result.verified;
        result.fields=fields;
      } else if (action==='copy') {
        const source=db.versions.find(v=>v.id===body.versionId&&(v.sharedAt||v.owner===actor));
        if (!source) throw new Error('找不到可复制的题目版本。');
        result={id:randomUUID(),owner:actor,fields:source.fields,origin:{title:source.fields.title,version:source.version,id:source.id}};
        db.drafts.push(result);
      } else if (action==='verify'||action==='publish') {
        const draft=db.drafts.find(d=>d.id===body.id&&d.owner===actor);
        if (!draft) throw new Error('请先保存草稿。');
        const fingerprint=hash(draft.fields);
        if (action==='verify') {
          const correct=await run(draft.fields,draft.fields.reference);
          const wrong=await run(draft.fields,draft.fields.wrong);
          if (!correct.passed||wrong.passed||wrong.error||!wrong.checks.some(c=>!c.passed)) {
            throw new Error('参考解应全部通过，且常见错误应正常运行并至少失败一项。');
          }
          draft.verified=fingerprint;
          result={id:draft.id,verified:true};
        } else {
          if (draft.verified!==fingerprint) throw new Error('请先验证当前草稿版本。');
          const previous=db.versions.filter(v=>v.draftId===draft.id).at(-1);
          result=previous?.fingerprint===fingerprint?previous:{id:randomUUID(),draftId:draft.id,owner:actor,
            version:(previous?.version||0)+1,origin:draft.origin,fields:draft.fields,fingerprint,at:timestamp()};
          if (result!==previous) db.versions.push(result);
          result={id:result.id,version:result.version};
        }
      } else if (action==='share'||action==='assign') {
        const version=db.versions.find(v=>v.id===body.versionId&&v.owner===actor);
        if (!version) throw new Error('请选择自己的已发布版本。');
        if (action==='share') {
          version.sharedAt=body.shared===true?timestamp():null;
          result={id:version.id,shared:Boolean(version.sharedAt)};
        } else {
          if (!allowed.includes(body.learner)) throw new Error('只能将题目发给已绑定的学员。');
          let item=db.assignments.find(a=>a.learner===body.learner&&a.versionId===version.id);
          if(!item){item={id:randomUUID(),owner:actor,learner:body.learner,versionId:version.id,attempts:[]};db.assignments.push(item);}
          result={id:item.id};
        }
      } else if (action==='check') {
        const task=db.assignments.find(item=>item.id===body.id&&item.learner===actor);
        if (!task) throw new Error('找不到分给你的题目。');
        if (typeof body.code!=='string'||!body.code.trim()||body.code.length>8000) throw new Error('请提交 1 至 8000 字符的代码。');
        const version=db.versions.find(v=>v.id===task.versionId);
        const checked=await run(version.fields,body.code);
        result={code:body.code,passed:checked.passed,at:timestamp(),error:checked.diagnostic?.title||
          (checked.error?'检查未完成':null)};
        task.attempts.push(result);
      } else throw new Error('未知的自编题操作。');
      await fs.writeFile(filename+'.tmp',JSON.stringify(db),{mode:0o600});
      await fs.rename(filename+'.tmp',filename);
      return result;
    });
    writes=operation;
    return operation;
  }
  return dispatch;
}
