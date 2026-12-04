import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {describePracticeCli,listPracticeCli,resolvePracticeCliInvocation} from '../lib/practice-cli.mjs';
import {practiceCatalog} from '../lib/practice-journey.mjs';

const tool=name=>fileURLToPath(new URL('../tools/'+name+'.mjs',import.meta.url));
const run=(name,...args)=>execFileSync(process.execPath,[tool(name),...args],{encoding:'utf8'});

test('engineering CLI discovery reports the curriculum and exposes only actual track-specific actions',()=>{
 assert.deepEqual(listPracticeCli().map(item=>item.track),Object.keys(practiceCatalog));
 assert.ok(describePracticeCli('order-launch').actions.some(action=>action.id==='check'));
 assert.ok(describePracticeCli('order-api').actions.some(action=>action.id==='baseline'));
 assert.throws(()=>resolvePracticeCliInvocation('order-batch','baseline',['repo']),/没有此命令/);
 assert.throws(()=>resolvePracticeCliInvocation('__proto__','verify',['repo']),/未知工程练习/);
 assert.throws(()=>resolvePracticeCliInvocation('order-batch','lab',['repo','unknown']),/未知 Lab/);
 assert.throws(()=>resolvePracticeCliInvocation('order-batch','verify',['repo','extra']),/用法/);
 assert.deepEqual(resolvePracticeCliInvocation('order-batch','lab',["folder's path",'preview']),
  {script:'order-batch.mjs',arguments:['lab',"folder's path",'preview']});
});

test('unified terminal entry provides discoverable help and delegates lab listing to the existing command',()=>{
 const manifest=JSON.parse(run('practice','list','--json'));
 assert.equal(manifest.format,'devlabs-practice-cli-1');
 assert.equal(manifest.catalog.length,10);
 assert.match(run('practice','help','order-api'),/baseline/);
 assert.deepEqual(JSON.parse(run('practice','help','order-reconciliation','--json')),describePracticeCli('order-reconciliation'));
 assert.deepEqual(JSON.parse(run('practice','order-batch','labs')),JSON.parse(run('order-batch','labs')));
});

test('unified terminal workflow reads progress and completes a real delivery and portable review',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),"devlabs learner's "));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'order-batch');
 const cli=(...args)=>JSON.parse(run('practice',...args));
 const batch=(...args)=>cli('order-batch',...args);
 assert.match(batch('status',root).next.command,/learner'\\''s/);
 await fs.mkdir(path.join(directory,'order-api'));
 await fs.writeFile(path.join(directory,'order-trace'),'corrupt directory');
 assert.equal(batch('prepare',root).ready,true);
 const overview=cli('overview',directory).items;
 assert.equal(overview.find(item=>item.track==='order-api').status,'empty');
 assert.equal(overview.find(item=>item.track==='order-trace').status,'unavailable');
 assert.equal(overview.find(item=>item.track==='order-batch').next.lab,'preview');
 assert.match(overview.find(item=>item.track==='order-batch').next.command,/^node tools\/practice\.mjs order-batch lab /);
 const starter=batch('lab',root,'preview').directory;
 assert.throws(()=>batch('verify',starter),error=>error.status===1&&JSON.parse(error.stdout).passed===false);
 const corrupt=path.join(root,'.git','devlabs-batch-evidence','11111111-2222-4333-8444-000000000001.json');
 await fs.writeFile(corrupt,'{damaged record');
 assert.equal(batch('status',root).unreadableReceipts,1);
 const lab=batch('lab',root,'overlap').directory;
 await fs.copyFile(new URL('../lib/order-batch-contract.mjs',import.meta.url),path.join(lab,'batch.mjs'));
 const saved=batch('save',lab);
 const assessment=batch('assess',lab);
 assert.equal(assessment.passed,true);
 assert.equal(assessment.environment.node,process.versions.node);
 assert.equal(assessment.environment.ruleset,cli('env','order-batch').ruleset);
 assert.equal(batch('deliver',lab).commit,saved.commit);
 assert.equal(batch('status',root).status,'completed');
 assert.deepEqual(batch('evidence',root),JSON.parse(run('order-batch','evidence',root)));
 assert.equal(batch('evidence',root).issues[0].status,'invalid-json');
 const receipt=path.join(path.dirname(corrupt),assessment.id+'.json');
 const previous={...assessment,environment:{...assessment.environment,node:'25.1.0'}};
 await fs.writeFile(receipt,JSON.stringify(previous));
 const bundle=path.join(directory,'delivery.json');
 await fs.writeFile(bundle,JSON.stringify(batch('pack',root,saved.commit)));
 assert.equal(cli('package','verify',bundle).integrity,'verified');
 const restored=path.join(directory,'restored');
 assert.equal(cli('package','restore',bundle,restored).restored,true);
 const review=batch('review',restored,saved.commit);
 assert.equal(review.status,'passed');
 assert.deepEqual(review.environmentChanges.find(item=>item.field==='node'),{
  field:'node',status:'changed',before:'25.1.0',after:process.versions.node
 });
 assert.equal(batch('evidence',restored).records.find(item=>item.id===assessment.id).environment.node,'25.1.0');
 assert.deepEqual(JSON.parse(await fs.readFile(receipt,'utf8')),previous);
 assert.equal(await fs.readFile(corrupt,'utf8'),'{damaged record');
});
