import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash, randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {rustPiLabs} from './curriculum.mjs';
import {runLocalCommand} from './local-command.mjs';
import {inspectRustToolchain} from './inventory-rust-verify.mjs';

const template = fileURLToPath(new URL('../templates/rust-pi/', import.meta.url));
const digest = text => createHash('sha256').update(text).digest('hex');
const summary = ({at, lab, kind, revision, outcome, predictionStatus, hints = 0, aiRequests = 0}) =>
  ({at, lab, kind, revision, outcome, ...(predictionStatus && {predictionStatus}), hints, aiRequests});
const passed = attempt => attempt?.outcome === 'passed' && attempt.predictionStatus !== 'incorrect';

export function rustPiEvidence(state) {
  return (state.rustPi?.attempts || []).map(summary);
}

export function rustPiResume(course) {
  const lab=rustPiLabs.find(item=>item.id===course?.selected);
  const session=lab&&course.sessions?.[lab.id];
  if(!session||passed(session.last)||(!session.prediction&&!session.last))return null;
  return {view:'rust-pi',title:lab.title,action:'继续 Rust × Pi',
    detail:session.last?.predictionStatus==='incorrect'?'上次预测不正确，打开原课重新核对。':
      session.last?.outcome==='failed'?'上次代码验收未通过，打开原课查看结果。':'返回上次打开的 Rust Lab，继续检查草稿。'};
}

function availability(lab, attempts, now) {
  if (!lab.requires) return {};
  const pass = attempts.find(a => a.lab === lab.requires && passed(a));
  if (!pass) return {locked:'先通过「'+rustPiLabs.find(l => l.id === lab.requires).title+'」。'};
  if (lab.delayDays) {
    const due = Date.parse(pass.at) + lab.delayDays * 86400000;
    if (now < due) return {locked:'延迟复测尚未开放', dueAt:new Date(due).toISOString()};
  }
  return {};
}

async function prepareFiles(dir, id, source) {
  await fs.mkdir(path.join(dir, 'src'), {recursive:true});
  await fs.mkdir(path.join(dir, 'tests'), {recursive:true});
  const starter = [['Cargo.toml','Cargo.toml'], ['Cargo.lock','Cargo.lock'], [id+'/contract.rs','tests/contract.rs']];
  if (id === 'tail') starter.push([id+'/PI-LICENSE','PI-LICENSE']);
  if (source === undefined) starter.push([id+'/lib.rs','src/lib.rs']);
  for (const [from,to] of starter) {
    try { await fs.copyFile(path.join(template,from), path.join(dir,to), fs.constants.COPYFILE_EXCL); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const file = path.join(dir,'src/lib.rs');
  if (source !== undefined) await fs.writeFile(file, source);
  return file;
}

// Grade the saved source against platform fixtures even if the learner changes local tests.
async function verify(id, source) {
  const tools = await inspectRustToolchain();
  if (tools.status !== 'ready') return {outcome:'unavailable', output:'需要 rustc 和 cargo 1.85 或以上。'};
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-rust-pi-'));
  try {
    await prepareFiles(dir, id, source);
    const result = await runLocalCommand('cargo',['test','--locked','--offline','--test','contract','--','--nocapture','--test-threads=1'],{
      cwd:dir, timeout:30000, env:{RUSTUP_HOME:process.env.RUSTUP_HOME || path.join(os.homedir(),'.rustup'),
        CARGO_HOME:path.join(dir,'.cargo-home'), CARGO_TERM_COLOR:'never'}
    });
    const output = result.output.replaceAll(dir,'.');
    const complete = /test result: ok\. [1-9]\d* passed; 0 failed;/.test(output);
    return {outcome:result.code === null ? 'interrupted' : result.code === 0 && complete ? 'passed' : 'failed',
      output:output.slice(-12000)};
  } finally { await fs.rm(dir, {recursive:true,force:true}); }
}

export function createRustPi(directory, clock = Date.now, verifier = verify) {
  return async function handle(state, body, askTutor) {
    const course = state.rustPi ||= {sessions:{}, attempts:[], selected:'loop'};
    const lab = rustPiLabs.find(item => item.id === (body.lab ?? course.selected));
    if (!lab) throw new Error('未知 Rust Lab。');
    const now = clock();
    const access = availability(lab, course.attempts, now);
    if (access.locked) throw new Error(access.locked);
    const dir = path.join(directory,lab.id);
    const file = await prepareFiles(dir,lab.id);
    if (!(await fs.lstat(file)).isFile() || (await fs.stat(file)).size > 40000) throw new Error('lib.rs 需要为 40 KB 以内的普通文件。');
    let source = await fs.readFile(file,'utf8');
    const saved = course.sessions[lab.id] ||= {prediction:'', hints:0};
    const version = () => digest(JSON.stringify([source,saved.prediction]));
    if (body.action === 'open') course.selected = lab.id;
    else {
      if (body.version !== version()) throw new Error('草稿已在另一页或编辑器中改变。复制尚未保存的内容，再重新打开本课。');
      if (body.action === 'coach') {
        if (!lab.hints) throw new Error('独立任务关闭 AI。');
        const response = await askTutor('rust-pi/'+lab.id,lab.brief,source,body.question);
        saved.coach = {...response,revision:digest(source)};
      } else if (body.action === 'hint') {
        if (!lab.hints) throw new Error('独立任务关闭提示。');
        saved.hints = Math.min(saved.hints+1,lab.hints.length);
      } else if (body.action === 'check-prediction') {
        if (!lab.predictionChoices?.some(choice=>choice.id===saved.prediction)) {
          throw new Error('请先选择一种消息顺序。');
        }
        saved.predictionCheck = {
          revision:digest(saved.prediction),
          status:saved.prediction===lab.predictionAnswer?'correct':'incorrect'
        };
      } else if (['save','run'].includes(body.action)) {
        if (typeof body.code !== 'string' || Buffer.byteLength(body.code)>40000 ||
            typeof body.prediction !== 'string' || body.prediction.length>3000) throw new Error('代码或预测过长。');
        if (body.action === 'run' && !body.prediction.trim()) throw new Error('请先写下预测，再运行验收。');
        if (body.action === 'run' && lab.predictionChoices && !lab.predictionChoices.some(choice=>choice.id===body.prediction)) {
          throw new Error('请选择对修复前示例的预测，再运行验收。');
        }
        if (body.code !== source) {
          const temp = file+'.'+randomUUID()+'.tmp';
          await fs.writeFile(temp,body.code,{flag:'wx'});
          await fs.rename(temp,file);
          source = body.code;
        }
        saved.prediction = body.prediction;
        if (body.action === 'run') {
          const result = await verifier(lab.id,source);
          const predictionStatus = lab.predictionAnswer && (body.prediction===lab.predictionAnswer?'correct':'incorrect');
          saved.last = {...result, revision:digest(source), at:new Date(now).toISOString(),
            ...(predictionStatus && {predictionStatus,predictionRevision:digest(body.prediction)})};
          course.attempts.push(summary({...saved.last,lab:lab.id,kind:lab.kind,hints:saved.hints,
            aiRequests:state.aiUses?.['rust-pi/'+lab.id] || 0}));
        }
      } else throw new Error('未知 Rust Lab 操作。');
    }
    const catalog = rustPiLabs.map(({id,title,kind,...item})=>({id,title,kind,...availability(item,course.attempts,now),
      passed:course.attempts.some(a=>a.lab===id && passed(a))}));
    const {hints,requires,delayDays,predictionAnswer,...lesson} = lab;
    if (lesson.predictionChoices) lesson.predictionSource = await fs.readFile(path.join(template,lab.id,'lib.rs'),'utf8');
    const predictionCheck = saved.predictionCheck?.revision===digest(saved.prediction)
      ? saved.predictionCheck.status : undefined;
    return {catalog,lesson,source,version:version(), path:verifier===verify?file:lab.id,prediction:saved.prediction,predictionCheck,
      hints:(hints||[]).slice(0,saved.hints), moreHints:saved.hints < (hints?.length||0),
      coach:saved.coach, last:saved.last && {...saved.last,current:saved.last.revision===digest(source),
        predictionCurrent:saved.last.predictionRevision===digest(saved.prediction)}, attempts:rustPiEvidence(state).slice(-12)};
  };
}
