import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInventoryTransfer} from '../lib/inventory-transfer.mjs';
import {handleGuidedPractice} from '../lib/guided-practice.mjs';
import {clubPilotSummary,recordClubPilot} from '../lib/club-pilot.mjs';
import {createInventoryRetest,inventoryRetestStatus} from '../lib/inventory-retest.mjs';

const solution=`function createInventory(initial) {
  const stock={...initial}, records=new Map();
  return {
    reserve(id, lines) {
      const signature=JSON.stringify(lines.map(x=>[x.sku,x.quantity]).sort());
      const record=records.get(id);
      if (record) return !record.released && record.signature===signature ? 201:409;
      if (lines.some(({sku,quantity})=>!Object.hasOwn(stock,sku)||stock[sku]<quantity)) return 409;
      for (const {sku,quantity} of lines) stock[sku]-=quantity;
      records.set(id,{signature,lines,released:false});
      return 201;
    },
    release(id) {
      const record=records.get(id);
      if (!record) return 404;
      if (!record.released) for (const {sku,quantity} of record.lines) stock[sku]+=quantity;
      record.released=true;
      return 200;
    },
    snapshot(){return {...stock};}
  };
}
module.exports={createInventory};
`;

test('inventory project checks atomic HTTP behavior and creates an independently stored Git delivery',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-inventory-'));
  try {
    process.env.DEVLABS_DATA_DIR=root;
    const {command}=await import('../server.mjs');
    const directory=path.join(await fs.realpath(root),'case');
    const template=fileURLToPath(new URL('../templates/inventory-transfer',import.meta.url));
    const run=createInventoryTransfer({directory,template,command});
    await assert.rejects(run({}, {action:'open'}),/先完成社团项目/);
    const state={clubProject:{step:3}};
    const first=await run(state,{action:'open'});
    await assert.rejects(run(state,{action:'save',revision:'stale',code:solution}),/已在别处修改/);
    const imperfect=solution.replace('if (!record.released) for','for');
    const failed=await run(state,{action:'check',revision:first.revision,code:imperfect});
    assert.equal(failed.latest.passed,false);
    const passed=await run(state,{action:'deliver',revision:failed.revision,code:solution});
    assert.equal(passed.latest.passed,true);
    assert.match(passed.commit,/^[a-f0-9]+$/);
    const delivery=await command('git',['show','HEAD:store.cjs'],{cwd:directory});
    assert.equal(delivery.output,solution);
    assert.equal((await run(state,{action:'open'})).checks,2);
    const drill={action:'run',exercise:'release-regression',prediction:12};
    assert.equal(handleGuidedPractice(state,{...drill,caseId:'once'}).actual,12);
    assert.equal(handleGuidedPractice(state,{...drill,caseId:'twice'}).actual,15);
    const repairDirectory=path.join(await fs.realpath(root),'case-repair');
    const repair=createInventoryTransfer({directory:repairDirectory,template,command,repair:true});
    await assert.rejects(repair({},{action:'open'}),/先交付/);
    const broken=await repair(state,{action:'check'});
    assert.throws(()=>handleGuidedPractice(state,{...drill,caseId:'once'}),/对应的训练环节/);
    assert.equal(broken.latest.passed,false);
    assert.match(broken.latest.detail,/释放只补回对应订单/);
    await assert.rejects(repair(state,{action:'deliver',code:solution,revision:broken.revision}),/先填写/);
    const shipped=await repair(state,{action:'deliver',code:solution,revision:broken.revision,regression:{stock:12,quantity:3,expected:12}});
    assert.equal(shipped.latest.passed,true);
    const savedRegression=await command('git',['show','HEAD:repair-regression.json'],{cwd:repairDirectory});
    assert.deepEqual(JSON.parse(savedRegression.output),{stock:12,quantity:3,expected:12});
  } finally {await fs.rm(root,{recursive:true,force:true});}
});

test('delayed inventory retest verifies the supplied commit against a fresh failure and existing HTTP behavior', async () => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-inventory-retry-test-'));
  try {
    const {execFileSync,spawnSync}=await import('node:child_process');
    const tool=fileURLToPath(new URL('../tools/inventory-retest.mjs',import.meta.url));
    const directory=path.join(root,'learner');
    const teacher=(...args)=>spawnSync(process.execPath,[tool,...args],{encoding:'utf8',timeout:15000});
    const git=(...args)=>execFileSync('git',['-c','user.name=Test Learner','-c','user.email=test@devlabs.local',
      '-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd:directory,encoding:'utf8'}).trim();
    const prepared=teacher('prepare',directory);
    assert.equal(prepared.status,0,prepared.stderr);
    const baseline=JSON.parse(prepared.stdout).baseline;
    assert.equal(git('rev-parse','HEAD'),baseline);
    assert.equal(teacher('prepare',directory).status,1);
    assert.equal(teacher('review',directory,baseline).status,1);
    const original=await fs.readFile(path.join(directory,'store.cjs'),'utf8');
    const regression=`
      const assert = require('node:assert/strict');
      module.exports = create => {
        const inventory = create({red: 5, blue: 1});
        assert.equal(inventory.reserve('cart', [{sku: 'red', quantity: 3}, {sku: 'blue', quantity: 2}]), 409);
        assert.deepEqual(inventory.snapshot(), {red: 5, blue: 1});
        assert.equal(inventory.reserve('cart', [{sku: 'red', quantity: 3}, {sku: 'blue', quantity: 1}]), 201);
        assert.deepEqual(inventory.snapshot(), {red: 2, blue: 0});
      };
    `;
    await fs.writeFile(path.join(directory,'regression.cjs'),regression);
    git('add','--','regression.cjs');
    git('commit','-qm','test: reproduce same ID failure');
    const broken=git('rev-parse','HEAD');
    const failed=teacher('review',directory,broken);
    assert.equal(failed.status,1,failed.stderr);
    assert.deepEqual(JSON.parse(failed.stdout).checks.map(check=>check.passed),[true,false,false,true]);
    await fs.writeFile(path.join(directory,'store.cjs'),solution);
    await fs.writeFile(path.join(directory,'regression.cjs'),'module.exports = () => {};\n');
    git('commit','-qam','fix with a no-op test');
    const unrelated=teacher('review',directory,git('rev-parse','HEAD'));
    assert.equal(unrelated.status,1,unrelated.stderr);
    assert.deepEqual(JSON.parse(unrelated.stdout).checks.map(check=>check.passed),[false,true,true,true]);
    await fs.writeFile(path.join(directory,'regression.cjs'),regression);
    git('commit','-qam','fix: retain only successful reservations');
    const fixed=git('rev-parse','HEAD');
    // Review uses the selected commit even after the working copy changes.
    await fs.writeFile(path.join(directory,'store.cjs'),original);
    const passed=teacher('review',directory,fixed);
    assert.equal(passed.status,0,passed.stderr);
    const report=JSON.parse(passed.stdout);
    assert.equal(report.commit,fixed);
    assert.equal(report.passed,true);
    assert.equal(await fs.readFile(path.join(directory,'store.cjs'),'utf8'),original);

    const state={inventoryProject:{commit:'abc1234',firstDeliveredAt:'2026-11-24T00:00:00.000Z',
      deliveredAt:'2026-11-29T00:00:00.000Z'}};
    const observation={kind:'inventory-retest',sessionId:'first',requestId:crypto.randomUUID(),
      report:passed.stdout,help:'teacher',note:'提示学员检查失败后是否保存请求编号。'};
    assert.throws(()=>recordClubPilot(state,{...observation,report:JSON.stringify({...report,passed:false})}),/结果不符/);
    const saved=recordClubPilot(state,observation);
    assert.deepEqual(recordClubPilot(state,observation),saved);
    const review=clubPilotSummary(state,{id:'second',startedAt:'2026-12-01T10:00:00.000Z'},
      Date.parse('2026-12-01T01:00:00.000Z'));
    assert.equal(review.projectReview.inventory.dueAt,'2026-12-01T00:00:00.000Z');
    assert.equal(review.projectReview.inventory.due,true);
    assert.deepEqual(review.projectReview.reviews,[saved]);
    assert.deepEqual(review.observations,[]);
  } finally {await fs.rm(root,{recursive:true,force:true});}
});

test('web inventory retest enforces release time, protects drafts and records a real independent delivery', async () => {
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-web-retest-')));
  try {
    const {command}=await import('../server.mjs');
    const directory=path.join(root,'inventory-retest');
    const template=fileURLToPath(new URL('../templates/inventory-transfer/',import.meta.url));
    const tool=fileURLToPath(new URL('../tools/inventory-retest.mjs',import.meta.url));
    let time=Date.parse('2026-12-01T00:00:00.000Z')-1;
    const run=createInventoryRetest({directory,template,tool,command:(...args)=>command(args[0],args[1],{...args[2],home:root}),
      clock:()=>time});
    const state={inventoryProject:{commit:'abc1234',firstDeliveredAt:'2026-11-24T00:00:00.000Z',
      deliveredAt:'2026-11-29T00:00:00.000Z'}};
    assert.equal(inventoryRetestStatus(state,time).status,'scheduled');
    await assert.rejects(run(state,{action:'open'}),/七天后/);
    await assert.rejects(fs.access(directory),{code:'ENOENT'});
    time++;
    const opened=await run(state,{action:'open'});
    assert.equal(opened.status,'started');
    const write=(scene,action,updates={})=>run(state,{action,revision:scene.revision,...scene.draft,...updates});
    const unrelated=await write(opened,'reproduce',{regression:'module.exports=()=>{};\n'});
    assert.equal(unrelated.reproduction.status,'passes-baseline');
    const regression=`const assert=require('node:assert/strict');
module.exports=create=>{
  const inventory=create({cards:4,boxes:1});
  assert.equal(inventory.reserve('cart',[{sku:'cards',quantity:1},{sku:'boxes',quantity:2}]),409);
  assert.deepEqual(inventory.snapshot(),{cards:4,boxes:1});
  assert.equal(inventory.reserve('cart',[{sku:'cards',quantity:2}]),201);
};
`;
    await assert.rejects(write(opened,'save',{regression}),/另一页面/);
    const reproduced=await write(unrelated,'reproduce',{regression});
    assert.equal(reproduced.reproduction.status,'reproduced');
    const saved=await write(reproduced,'save',{code:solution});
    assert.equal(saved.reproduction.status,'reproduced','editing implementation keeps the same counterexample evidence');
    await assert.rejects(run(state,{action:'delivery-diff'}),/交付后/);
    assert.deepEqual((await run(JSON.parse(JSON.stringify(state)),{action:'open'})).draft,saved.draft);
    const checked=await write(saved,'check');
    assert.equal(checked.attempts.at(-1).passed,true);
    assert.equal(checked.commit,null);
    assert.equal(clubPilotSummary(state).projectReview.automatic,null);
    await fs.writeFile(path.join(directory,'store.cjs'),'// Another editor');
    const conflict=await write(checked,'deliver');
    assert.equal(conflict.commit,null);
    assert.match(conflict.attempts.at(-1).deliveryError,/其他编辑器/);
    assert.equal(await fs.readFile(path.join(directory,'store.cjs'),'utf8'),'// Another editor');
    await fs.writeFile(path.join(directory,'store.cjs'),opened.draft.code);
    const delivered=await write(conflict,'deliver');
    assert.equal(delivered.status,'completed');
    assert.equal((await write(conflict,'deliver')).commit,delivered.commit);
    const committed=await command('git',['show',delivered.commit+':regression.cjs'],{cwd:directory,home:root});
    assert.equal(committed.output,regression);
    await fs.writeFile(path.join(directory,'store.cjs'),'// Working tree only');
    const deliveryDiff=await run(state,{action:'delivery-diff'});
    assert.equal(deliveryDiff.commit,delivered.commit);
    assert.match(deliveryDiff.diff,/diff --git a\/regression\.cjs b\/regression\.cjs/);
    assert.doesNotMatch(deliveryDiff.diff,/Working tree only/);
    const requestId=crypto.randomUUID();
    const recheck={action:'delivery-recheck',commit:delivered.commit,requestId};
    const receipt=await run(state,recheck);
    assert.equal(receipt.receipts.at(-1).passed,true);
    assert.equal((await run(state,recheck)).receipts.length,1);
    assert.equal(await fs.readFile(path.join(directory,'store.cjs'),'utf8'),'// Working tree only');
    const note={action:'delivery-comment',commit:delivered.commit,file:'store.cjs',line:1,
      note:'请补充缺货后的状态说明。',requestId:crypto.randomUUID()};
    await assert.rejects(run(state,note),/只有教师/);
    await assert.rejects(run(state,{...note,line:9999},{teacher:true}),/行号/);
    const {comments}=await run(state,note,{teacher:true});
    assert.equal((await run(state,note,{teacher:true})).comments.length,1);
    assert.equal(inventoryRetestStatus(state).pendingReviewCommit,delivered.commit);
    const close={action:'delivery-comment-status',commit:delivered.commit,commentId:comments[0].id,
      status:'resolved',requestId:crypto.randomUUID()};
    await run(state,close,{teacher:true});
    assert.equal(inventoryRetestStatus(state).pendingReviews,0);
    await run(state,{...close,status:'open',requestId:crypto.randomUUID()},{teacher:true});
    await run(state,close,{teacher:true});
    assert.equal(inventoryRetestStatus(state).pendingReviews,1,'retry cannot undo the later reopening');
    await assert.rejects(run(state,{action:'delivery-diff',commit:delivered.baseline}),/已登记/);

    await fs.writeFile(path.join(directory,'store.cjs'),solution);
    const started=await run(state,{action:'start-revision',parent:delivered.commit});
    assert.ok(started.sceneId);
    assert.equal(started.parent,delivered.commit);
    assert.deepEqual(started.draft,delivered.draft);
    const revisionRequest={action:'deliver',sceneId:started.sceneId,revision:started.revision,
      ...started.draft,code:solution+'\n// Revision audit\n'};
    await assert.rejects(run(state,{...revisionRequest,action:'save',sceneId:'stale'}),/版本已更新/);
    const revised=await run(state,revisionRequest);
    assert.equal(revised.commit,delivered.commit);
    const [revision]=revised.delivery.revisions;
    assert.equal(revision.parent,delivered.commit);
    assert.notEqual(revision.commit,delivered.commit);
    assert.equal(revision.attempts.at(-1).checks.length,4);
    assert.equal((await run(state,revisionRequest)).delivery.revisions.length,1);
    assert.match((await run(state,{action:'delivery-diff',commit:revision.commit})).diff,/Revision audit/);
    assert.doesNotMatch((await run(state,{action:'delivery-diff',commit:delivered.commit})).diff,/Revision audit/);
    assert.doesNotMatch(JSON.stringify(revised.delivery),/module\.exports/);
    assert.equal(revised.delivery.comments[0].events.length,3);
    const teacher=clubPilotSummary(state).projectReview.automatic;
    assert.equal(teacher.commit,delivered.commit);
    assert.equal(teacher.checks.length,4);
    assert.equal(teacher.revisions[0].commit,revision.commit);
    assert.doesNotMatch(JSON.stringify(teacher),/module\.exports/);
    assert.deepEqual(state.inventoryProject,{commit:'abc1234',firstDeliveredAt:'2026-11-24T00:00:00.000Z',
      deliveredAt:'2026-11-29T00:00:00.000Z'});
  } finally {await fs.rm(root,{recursive:true,force:true});}
});
