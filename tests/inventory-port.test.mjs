import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectPython} from '../lib/runtime-preflight.mjs';
import {clubPilotSummary} from '../lib/club-pilot.mjs';
import {portfolioItems} from '../lib/learning-extras.mjs';
import {createInventoryPort,inventoryPortEvidence} from '../lib/inventory-port.mjs';
import {portSamples} from '../lib/inventory-port-cases.mjs';
import {readPortTrace} from '../lib/inventory-port-debug.mjs';

const draft={
  'policy.py':`def signature(lines):
    return tuple(sorted((line["sku"], line["quantity"]) for line in lines))
`,
  'inventory.py':`from policy import signature

class Inventory:
    def __init__(self, initial):
        self.stock = dict(initial)
        self.reservations = {}

    def reserve(self, order_id, lines):
        normalized = signature(lines)
        existing = self.reservations.get(order_id)
        if existing:
            return 201 if not existing[1] and existing[0] == normalized else 409
        if any(self.stock.get(sku, 0) < quantity for sku, quantity in normalized):
            return 409
        for sku, quantity in normalized:
            self.stock[sku] -= quantity
        self.reservations[order_id] = (normalized, False)
        return 201

    def release(self, order_id):
        if order_id not in self.reservations:
            return 404
        lines, released = self.reservations[order_id]
        if not released:
            for sku, quantity in lines:
                self.stock[sku] += quantity
            self.reservations[order_id] = (lines, True)
        return 200

    def snapshot(self):
        return dict(self.stock)
`
};

test('Python port compares real HTTP responses, catches an unseen state journey, and preserves both deliveries',async t=>{
  const runtime=await inspectPython(async (bin,args,options)=>{
    const result=spawnSync(bin,args,{...options,encoding:'utf8'});
    return {code:result.status,output:result.stdout};
  });
  if (runtime.status!=='ready') return t.skip('Python 3.10+ is optional for the JavaScript curriculum');
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-port-test-')));
  const sourceDirectory=path.join(root,'inventory-retest'),directory=path.join(root,'inventory-port');
  const template=fileURLToPath(new URL('../templates/inventory-port',import.meta.url));
  const inventoryTemplate=fileURLToPath(new URL('../templates/inventory-transfer',import.meta.url));
  try {
    process.env.DEVLABS_DATA_DIR=root;
    const {command}=await import('../server.mjs');
    const tool=fileURLToPath(new URL('../tools/inventory-retest.mjs',import.meta.url));
    execFileSync(process.execPath,[tool,'prepare',sourceDirectory]);
    const jsFile=path.join(sourceDirectory,'store.cjs');
    const fixedJs=(await fs.readFile(jsFile,'utf8')).replace('        reservations.set(id, { lines: [], signature, released: true });\n','')+
      '\nconsole.log("JS runtime output");\n';
    await fs.writeFile(jsFile,fixedJs);
    const git=(cwd,...args)=>execFileSync('git',['-c','user.name=Test Learner','-c','user.email=test@devlabs.local',
      '-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8'}).trim();
    git(sourceDirectory,'commit','-qam','Fix retries');
    const sourceCommit=git(sourceDirectory,'rev-parse','HEAD');
    const state={inventoryRetest:{commit:sourceCommit}};
    let time=Date.parse('2026-03-01T10:00:00Z');
    const run=createInventoryPort({directory,sourceDirectory,template,inventoryTemplate,command,clock:()=>time});
    await assert.rejects(run({},{action:'open'}),/先完成网页库存复测/);
    const opened=await run(state,{action:'open'});
    const submit=(model,action,code,extra)=>run(state,{action,revision:model.revision,draft:code,...extra});
    assert.equal(opened.sourceCommit,sourceCommit);
    assert.deepEqual(Object.keys(opened.draft),['inventory.py','policy.py']);
    const wrong={...draft,'inventory.py':draft['inventory.py']
      .replace('self.reservations = {}','self.reservations = {}\n        self.failures = {}')
      .replace('        existing =','        if self.failures.get(order_id) == normalized:\n            return 409\n        existing =')
      .replace('return 409\n        for sku','self.failures[order_id] = normalized\n            return 409\n        for sku')};
    const saved=await submit(opened,'save',wrong);
    await assert.rejects(submit(opened,'save',draft),/其他页面更新/);
    assert.deepEqual((await run(JSON.parse(JSON.stringify(state)),{action:'open'})).draft,wrong);
    const sampleOptions={sampleId:'atomic',requestId:'test-sample-request-1'};
    const sample=await submit(saved,'sample',wrong,sampleOptions);
    assert.equal(sample.latestSample.passed,true);
    assert.equal(sample.commit,null);
    assert.deepEqual(sample.latestSample.python,sample.latestSample.js);
    assert.match(sample.debugRun.logs.js.stdout,/JS runtime output/);
    assert.equal(sample.debugRun.execution.js.version,process.version);
    assert.equal(sample.debugRun.execution.python.version,runtime.version);
    assert.ok(sample.debugRun.execution.python.elapsedMs>=0);
    assert.equal(sample.receipt.replayed,false);
    const resumed=await run(JSON.parse(JSON.stringify(state)),{...sampleOptions,action:'sample',revision:saved.revision,draft:wrong});
    assert.equal(resumed.debugRun.id,sample.debugRun.id);
    assert.equal(resumed.receipt.replayed,true);
    assert.equal(resumed.attempts.length,sample.attempts.length);
    await assert.rejects(submit(saved,'sample',wrong,{...sampleOptions,sampleId:'identity'}),/用于其他内容/);
    const failed=await submit(sample,'check',wrong);
    assert.equal(failed.attempts.at(-1).passed,false);
    assert.deepEqual(failed.practice.map(item=>item.id),['atomic']);
    assert.equal(failed.practice[0].steps[0].expected,undefined);
    assert.doesNotMatch(JSON.stringify(failed),/"restock"|"clip"/);
    assert.equal(clubPilotSummary(state).projectReview.port,null);
    const practiced=await run(state,{action:'train',skill:'atomic',prediction:409});
    assert.equal(practiced.trainingResult.actual,201);
    assert.deepEqual(practiced.draft,wrong);
    assert.equal(practiced.attempts.length,failed.attempts.length);
    const invalid={...draft,'inventory.py':'def invalid statement\n'};
    const unavailable=await submit(practiced,'sample',invalid,{sampleId:'atomic'});
    assert.equal(unavailable.attempts.at(-1).diagnostics.python,'process-error');
    assert.equal(unavailable.attempts.at(-1).checks[0].python,'unavailable');
    assert.equal(unavailable.attempts.at(-1).checks[0].js,'passed');
    assert.deepEqual(unavailable.debugRun.location,{file:'inventory.py',line:1});
    const invalidAssessment=await submit(unavailable,'check',invalid);
    assert.equal(invalidAssessment.debugRun,undefined);
    assert.equal(invalidAssessment.attempts.at(-1).location,undefined);
    const runtimeFailure={...draft,'inventory.py':draft['inventory.py'].replace('if order_id not in self.reservations:',
      'raise ValueError("do not expose this traceback")\n        if order_id not in self.reservations:')};
    const runtimeSample=await submit(invalidAssessment,'sample',runtimeFailure,{sampleId:'release'});
    assert.equal(runtimeSample.debugRun.location.file,'inventory.py');
    assert.doesNotMatch(JSON.stringify(runtimeSample.debugRun),/do not expose this traceback|private\/var/);
    assert.deepEqual(runtimeSample.debugRun.python,[{status:201,body:{}}]);
    assert.deepEqual(runtimeSample.debugRun.mismatch,{js:-1,python:1});
    const mixedOutput={...draft,'inventory.py':draft['inventory.py']+'\nprint("extra output")\n'};
    const contaminated=await submit(runtimeSample,'sample',mixedOutput,{sampleId:'atomic'});
    assert.equal(contaminated.latestSample.passed,true);
    assert.equal(contaminated.debugRun.logs.python.stdout,'extra output\n');
    const warning={...draft,'inventory.py':draft['inventory.py']+
      '\nimport sys\nprint("local diagnostic", file=sys.stderr)\nprint("x" * 65000)\n'};
    const withWarning=await submit(contaminated,'sample',warning,{sampleId:'atomic'});
    assert.equal(withWarning.latestSample.passed,true);
    assert.equal(withWarning.debugRun.logs.python.stderr,'local diagnostic\n');
    assert.equal(withWarning.debugRun.logs.python.stdout.length,4000);
    assert.equal(withWarning.debugRun.logs.python.truncated,true);
    const privateOutput={...draft,'inventory.py':draft['inventory.py'].replace('self.stock = dict(initial)',
      'print("private run", sorted(initial))\n        self.stock = dict(initial)')};
    const checked=await submit(withWarning,'check',privateOutput);
    assert.equal(checked.attempts.at(-1).diagnostics.python,null);
    assert.equal(checked.attempts.at(-1).passed,true);
    assert.equal(checked.commit,null);
    assert.equal(checked.latestSample.logs,undefined);
    assert.doesNotMatch(JSON.stringify({attempt:checked.attempt,evidence:inventoryPortEvidence(state)}),
      /private run|local diagnostic|JS runtime output|"restock"|"clip"/);
    const synchronized=await submit(checked,'save',draft);
    const scenario={title:'同一编号重试',initial:{paper:4},steps:[
      {operation:'reserve',order:'cart',goods:[{sku:'paper',quantity:5}],status:409},
      {operation:'reserve',order:'cart',goods:[{sku:'paper',quantity:1}],status:201},
      {operation:'stock',status:200,stock:{paper:3}}
    ]};
    await assert.rejects(run(state,{action:'case-save',scenario:{...scenario,steps:[
      {operation:'release',order:'http://example.test',status:200}
    ]}}),/接口格式/);
    const savedCase=await run(state,{action:'case-save',scenario});
    const {id:caseId,version}=savedCase.savedCases[0];
    const coverageBody={action:'coverage-run',caseId,version,requestId:'coverage-request-1'};
    const covered=await run(state,coverageBody);
    const record=covered.coverageRun;
    assert.equal(record.reference.status,'matched');
    assert.deepEqual(record.results.map(item=>item.status),['missed','detected','missed','missed']);
    assert.deepEqual(record.results[1],{id:'failed-order-lock',title:'缺货后的编号被锁定',status:'detected',step:2,
      reference:{status:201,body:{}},actual:{status:409,body:{}}});
    assert.equal((await run(JSON.parse(JSON.stringify(state)),coverageBody)).coverageRun.id,record.id);
    const help={runId:record.id,fault:'repeat-release'};
    const lesson=await run(state,{action:'coverage-lesson',...help});
    assert.ok(lesson.lesson.steps.every(step=>!Object.hasOwn(step,'expected')));
    const practicedCoverage=await run(state,{action:'coverage-practice',...help,prediction:4});
    assert.equal(practicedCoverage.practice.passed,true);
    assert.equal(inventoryPortEvidence(state).coveragePractice.length,1);
    const wrongCase=await run(state,{action:'case-save',scenario:{...scenario,title:'错误预测',
      steps:[{operation:'stock',status:404}]}});
    const wrongId=wrongCase.selectedCase;
    const wrongCheck=await run(state,{action:'coverage-run',caseId:wrongId,version:1});
    assert.equal(wrongCheck.coverageRun.reference.status,'incorrect');
    assert.deepEqual(wrongCheck.coverageRun.results,[]);
    const customRequest={action:'case-run',caseId,version,revision:synchronized.revision,requestId:'custom-run-request-1'};
    const customRun=await run(state,customRequest);
    assert.equal(customRun.debugRun.passed,true);
    assert.equal(customRun.debugRun.scenario.steps[2].prediction.body.paper,3);
    const editedCase=await run(state,{action:'case-save',caseId,version,scenario:{...scenario,title:'重命名后的反例'}});
    assert.equal(editedCase.savedCases[0].version,2);
    await assert.rejects(run(state,{action:'case-save',caseId,version,scenario}),/版本已更新/);
    await assert.rejects(run(state,{action:'coverage-run',caseId,version}),/当前版本/);
    assert.equal(editedCase.coverage.records[0].status,'outdated');
    const savedTrace=await run(state,{action:'debug-read',runId:customRun.debugRun.id});
    assert.equal(savedTrace.run.scenario.title,'同一编号重试');
    assert.equal((await run(state,customRequest)).debugRun.id,customRun.debugRun.id);
    assert.notEqual(sample.debugRun.revision,contaminated.debugRun.revision);
    assert.equal(editedCase.debugRuns.filter(entry=>entry.kind==='sample').length,5);
    const archived=await run(state,{action:'case-archive',caseId,version:2,archived:true});
    assert.equal(archived.coverage.records[0].status,'archived');
    await assert.rejects(run(state,{action:'case-run',caseId,version:archived.savedCases[0].version,revision:synchronized.revision}),/未归档/);
    const restored=await run(state,{action:'case-archive',caseId,version:3,archived:false});
    const shipped=await submit(synchronized,'deliver',draft,{requestId:'deliver-run-request-1'});
    assert.equal(shipped.status,'completed');
    assert.equal((await submit(synchronized,'deliver',draft,{requestId:'deliver-run-request-1'})).attempt.id,shipped.attempt.id);
    assert.equal(git(directory,'show',shipped.commit+':policy.py'),draft['policy.py'].trim());
    assert.equal(git(sourceDirectory,'rev-parse','HEAD'),sourceCommit);
    assert.equal(await fs.readFile(jsFile,'utf8'),fixedJs);
    assert.equal(clubPilotSummary(state).projectReview.port.sourceCommit,sourceCommit);
    assert.equal(portfolioItems(state).at(-1).commit,shipped.commit);
    assert.equal(inventoryPortEvidence(state).training.length,1);
    assert.doesNotMatch(JSON.stringify(inventoryPortEvidence(state)),/class Inventory/);
    await fs.writeFile(path.join(directory,'inventory.py'),'invalid working tree');
    await assert.rejects(run(state,{action:'case-rerun',caseId,version:4,commit:sourceCommit}),/已登记/);
    const rerun=await run(state,{action:'case-rerun',caseId,version:restored.savedCases[0].version,commit:shipped.commit});
    assert.equal(rerun.debugRun.passed,true);
    assert.equal(rerun.debugRun.commit,shipped.commit);
    assert.equal(await fs.readFile(path.join(directory,'inventory.py'),'utf8'),'invalid working tree');
    const exported=await run(state,{action:'debug-export',runIds:[sample.debugRun.id,rerun.debugRun.id]});
    assert.deepEqual(exported.records.map(entry=>entry.kind),['sample','rerun']);
    assert.ok(exported.records.every(record=>record.logs===undefined));
    const withLogs=await run(state,{action:'debug-export',runIds:[sample.debugRun.id],includeLogs:true});
    assert.match(withLogs.records[0].logs.js.stdout,/JS runtime output/);

    await assert.rejects(run(state,{action:'challenge-start',phase:'delayed'}),/不可开始/);
    const transfer=await run(state,{action:'challenge-start',phase:'transfer'});
    const active=transfer.coverageChallenge.active;
    assert.equal((await run(state,{action:'open'})).coverageChallenge.active.id,active.id);
    assert.equal(transfer.coverage,undefined);
    assert.equal(transfer.samples,undefined);
    await assert.rejects(run(state,coverageBody),/独立任务进行中/);
    await assert.rejects(run(state,{action:'coverage-lesson',...help}),/独立任务进行中/);
    const request=(order,goods,status)=>({operation:'reserve',order,goods:goods.map(([sku,quantity])=>({sku,quantity})),status});
    const release=order=>({operation:'release',order,status:200});
    const stock=stock=>({operation:'stock',stock});
    const steps=[request('first',[['ribbon',2]],201),request('second',[['ribbon',3]],201),release('first'),
      release('first'),stock({ribbon:6}),release('second'),stock({ribbon:9})];
    const submitTransfer={action:'challenge-submit',id:active.id,steps};
    const transferResult=await run(state,submitTransfer);
    assert.equal(transferResult.coverageChallenge.state.transfer,'passed');
    assert.equal(transferResult.coverageChallenge.state.delayed,'waiting');
    assert.equal((await run(state,submitTransfer)).coverageChallenge.attempts.length,1);
    time=Date.parse(transferResult.coverageChallenge.due)-1;
    await assert.rejects(run(state,{action:'challenge-start',phase:'delayed'}),/不可开始/);
    time++;
    const delayed=await run(state,{action:'challenge-start',phase:'delayed'});
    const delayedResult=await run(state,{action:'challenge-submit',id:delayed.coverageChallenge.active.id,
      steps:[request('held',[['clip',3]],201),request('waiting',[['card',4],['clip',3]],409),
        stock({card:7,clip:2}),release('held'),request('waiting',[['clip',3],['card',4]],201),stock({card:3,clip:2})]});
    assert.equal(delayedResult.coverageChallenge.state.delayed,'passed');
    const coverageExport=await run(state,{action:'coverage-export',runIds:[record.id]});
    assert.equal(coverageExport.records.length,1);
    assert.equal(coverageExport.records[0].id,record.id);
    assert.deepEqual(coverageExport.assessments.map(item=>item.status),['passed','passed']);
    assert.ok(coverageExport.assessments.every(item=>!Object.hasOwn(item,'scenario')));
    assert.doesNotMatch(JSON.stringify(exported),/"restock"|"clip"|"class Inventory"/);
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});

test('public HTTP samples distinguish each inventory fault from the reference model',async ()=>{
  const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-stock-fault-test-'));
  try {
    process.env.DEVLABS_DATA_DIR=temporary;
    const {command}=await import('../server.mjs');
    const runner=fileURLToPath(new URL('../templates/inventory-port/trace.cjs',import.meta.url));
    const inventoryPort=fileURLToPath(new URL('../templates/inventory-port',import.meta.url));
    const inventoryTransfer=fileURLToPath(new URL('../templates/inventory-transfer',import.meta.url));
    const variants=[
      [null,[]],['partial-reserve',['atomic']],['failed-order-lock',['atomic']],
      ['ordered-signature',['identity']],['repeat-release',['release']]
    ];
    for (const [variant,targets] of variants) {
      const options=['--permission','--allow-net','--allow-fs-read='+inventoryPort,
        '--allow-fs-read='+inventoryTransfer,runner,'--fault-model'];
      const result=await command(process.execPath,variant?[...options,variant]:options,
        {input:JSON.stringify(portSamples),captureChannels:true, home:temporary});
      const {rows,diagnostic}=readPortTrace(result,portSamples);
      assert.equal(diagnostic,null,result.stderr);
      for (const [index,sample] of portSamples.entries()) {
        const expected=sample.steps.map(step=>step.expected);
        if (targets.includes(sample.id)) assert.notDeepEqual(rows[index],expected);
        else assert.deepEqual(rows[index],expected);
      }
    }
  } finally {await fs.rm(temporary,{recursive:true,force:true});}
});
