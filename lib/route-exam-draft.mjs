import {createHash,randomUUID} from 'node:crypto';

const fields={function:['code',16000],predict:['answer',1000],choice:['answer',12]};

export function currentExamDraft(exam) {
  const questionId=exam?.questions?.[exam.index]?.id;
  return questionId?exam.drafts?.find(item=>item.questionId===questionId)||null:null;
}

export function checkExamSubmission(exam,question,body) {
  const previous=currentExamDraft(exam);
  if (!previous&&body.examId===undefined&&body.draftRevision===undefined&&body.requestId===undefined) return null;
  if (!question||body.examId!==exam.id||body.questionId!==question.id) {
    throw new Error('考核题目已更新，请恢复当前考核后继续。');
  }
  const field=fields[question.kind]?.[0];
  if ((previous?.revision??null)!==(body.draftRevision??null)||
      previous&&body.action==='answer'&&body[field]!==previous[field]) {
    return {draftConflict:true,draft:previous,error:'草稿已更新，请比较两个版本后继续。'};
  }
  return null;
}

export function examAnswerReceipt(route,body) {
  if (body.requestId===undefined) return null;
  if (typeof body.requestId!=='string'||!/^[-a-zA-Z0-9]{16,80}$/.test(body.requestId)) {
    throw new Error('作答请求编号格式错误。');
  }
  const digest=createHash('sha256').update(JSON.stringify([
    body.examId,body.questionId,body.draftRevision,body.code,body.answer
  ])).digest('hex');
  const found=route.examAnswerReceipts?.find(entry=>entry.requestId===body.requestId);
  if (found&&found.digest!==digest) throw new Error('作答请求编号已用于其他内容。');
  return {requestId:body.requestId,digest,found};
}

export function routeExamDraft(route,body) {
  const exam=route.exam;
  const question=exam?.questions?.[exam.index];
  if (!question||exam.finished||exam.paused||typeof body.examId!=='string'||typeof body.questionId!=='string'||
      exam.id!==body.examId||question.id!==body.questionId) {
    throw new Error('考核题目已更新，请恢复当前考核后继续。');
  }
  if (!Object.hasOwn(fields,question.kind)) throw new Error('工程题的草稿通过练习仓库保存。');
  const [field,limit]=fields[question.kind];
  const previous=currentExamDraft(exam);
  if (body.action==='exam-draft-read') return {draft:previous||null};
  const value=body[field];
  if (typeof value!=='string'||value.length>limit||
      question.kind==='choice'&&value!==''&&(!/^(0|[1-9]\d*)$/.test(value)||Number(value)>=question.options.length)) {
    throw new Error('考核草稿格式不正确。');
  }
  if (previous?.[field]===value) return {saved:true,draft:previous};
  if ((previous?.revision??null)!==(body.revision??null)) {
    return {draftConflict:true,draft:previous||null,error:'另一窗口已保存考核草稿，请比较两个版本。'};
  }
  const draft={questionId:question.id,revision:randomUUID(),[field]:value,at:new Date().toISOString()};
  exam.drafts=[draft];
  return {saved:true,draft};
}
