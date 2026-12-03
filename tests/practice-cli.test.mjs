import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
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
 assert.equal(manifest.catalog.length,8);
 assert.match(run('practice','help','order-api'),/baseline/);
 assert.deepEqual(JSON.parse(run('practice','help','order-reconciliation','--json')),describePracticeCli('order-reconciliation'));
 assert.deepEqual(JSON.parse(run('practice','order-batch','labs')),JSON.parse(run('order-batch','labs')));
});
