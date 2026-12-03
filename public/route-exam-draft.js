import {apiFetch} from './account-api.js';

export async function postRoute(body) {
 const response=await apiFetch('/api/route',{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)
 });
 const data=await response.json();
 if(!response.ok&&!data.draftConflict)throw Object.assign(new Error(data.error),{status:response.status});
 return data;
}

export function bindExamDraft(host,{exam,question,server,key,legacy,onWrite}) {
 const field=question.kind==='function'?'code':'answer';
 const input=host.querySelector(field==='code'?'#route-code':'#route-answer');
 const choices=[...host.querySelectorAll('[name=route-choice]')];
 const status=host.querySelector('[data-exam-draft-status]');
 const conflicts=host.querySelector('[data-exam-draft-conflict]');
 const retry=host.querySelector('[data-exam-draft-retry]');
 const initial=field==='code'?question.code||'':'';
 const scope={examId:exam.id,questionId:question.id};
 if(input)input.maxLength=field==='code'?16000:1000;
 let saved=server,local,conflict=false,resolving=false,timer,queue=Promise.resolve(),disposed=false;
 const revision=()=>saved?.revision??null;
 const read=()=>input?.value??choices.find(item=>item.checked)?.value??'';
 const write=value=>{
  if(input)input.value=value;
  for(const choice of choices)choice.checked=choice.value===value;
  onWrite?.();
 };
 const persisted=value=>{
  try {
   if(value)sessionStorage.setItem(key,JSON.stringify(value));
   else sessionStorage.removeItem(key);
   return true;
  } catch {return false;}
 };
 try {local=JSON.parse(sessionStorage.getItem(key));} catch {}
 if(typeof local?.value!=='string')local=typeof legacy?.[field]==='string'?
  {value:legacy[field],baseRevision:null}:null;
 if(local?.value===(saved?.[field]??initial))local=null;
 write(local?.value??saved?.[field]??initial);
 const migrated=persisted(local);

 function label(message,canRetry=false) {
  if(disposed)return;
  status.textContent=message;
  retry.hidden=!canRetry;
 }
 function compare(newest) {
  if(disposed)return;
  if(!local){
   local={value:read(),baseRevision:revision()};
   persisted(local);
  }
  saved=newest;
  conflict=true;
  conflicts.hidden=false;
  conflicts.querySelector('[data-exam-server]').textContent=saved?.[field]??initial;
  conflicts.querySelector('[data-exam-local]').textContent=local?.value??read();
  label('另一窗口保存了不同的草稿，请选择要继续的版本。');
 }
 async function save() {
  if(conflict)throw new Error('请先选择要继续的考核草稿。');
  if(!local)return;
  const sent=local;
  label('正在同步考核草稿…');
  const result=await postRoute({action:'exam-draft-save',...scope,revision:sent.baseRevision,[field]:sent.value});
  if(disposed)return;
  if(result.draftConflict){
   compare(result.draft);
   throw new Error('请先选择要继续的考核草稿。');
  }
  saved=result.draft;
  if(!local||local===sent||local.value===saved[field])local=null;
  else local={...local,baseRevision:revision()};
  persisted(local);
  label(local?'草稿待同步。':'考核草稿已同步。');
 }
 async function flush() {
  clearTimeout(timer);
  queue=queue.catch(()=>{}).then(save);
  try {await queue;}
  catch(error){
   if(!conflict)label('暂未同步。'+error.message,true);
   throw error;
  }
 }
 function record() {
  local={value:read(),baseRevision:local?local.baseRevision:revision()};
  persisted(local);
  clearTimeout(timer);
  if(conflict){
   conflicts.querySelector('[data-exam-local]').textContent=local.value;
   return;
  }
  label('草稿待同步。');
  timer=setTimeout(()=>flush().catch(()=>{}),450);
 }
 for(const control of [input,...choices])control?.addEventListener('input',record);
 retry.onclick=()=>flush().catch(()=>{});
 for(const button of conflicts.querySelectorAll('button'))button.onclick=async()=>{
  if(disposed||resolving)return;
  resolving=true;
  const shown=revision();
  try {
   const {draft}=await postRoute({action:'exam-draft-read',...scope});
   if(disposed)return;
   if((draft?.revision??null)!==shown){compare(draft);return;}
   if(button.dataset.examChoice==='server'){
    local=null;write(draft?.[field]??initial);
   }else if(local)local={...local,baseRevision:shown};
   persisted(local);
   conflict=false;
   conflicts.hidden=true;
   label(local?'草稿待同步。':draft?'考核草稿已同步。':'当前题尚无已同步草稿。');
   await flush();
  }catch(error){label(error.message,Boolean(local&&!conflict));}
  finally {resolving=false;}
 };
 if(local&&local.baseRevision!==revision())compare(saved);
 else if(local){
  label('正在恢复浏览器草稿…');
  timer=setTimeout(()=>flush().catch(()=>{}),0);
 }else label(saved?'已恢复服务端考核草稿。':'编辑后会自动同步考核草稿。');
 return {flush,revision,showConflict:compare,migrated,
  dispose(){disposed=true;clearTimeout(timer);},
  clear(){persisted(null);}
 };
}
