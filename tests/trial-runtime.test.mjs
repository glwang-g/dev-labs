import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTrialRunner,trialOrigin} from '../lib/trial-runtime.mjs';

test('private trial restricts addresses and always removes its isolated execution process',async()=>{
  assert.equal(trialOrigin('https://192.168.2.10:4318').hostname,'192.168.2.10');
  for (const origin of ['http://192.168.2.10','https://8.8.8.8','https://0.0.0.0','https://192.168.2.10/path']) {
    assert.throws(()=>trialOrigin(origin),/HTTPS 私有 IPv4/);
  }
  const commands=[];
  const run=createTrialRunner({root:'/devlabs',image:'sha256:fixture',
    command:async(bin,args,options)=>{
      commands.push({bin,args,options});
      if (args[0]==='run') throw new Error('执行中断');
    }
  });
  await assert.rejects(run(['--allow-fs-read=/devlabs/lib/execution-diagnostic.mjs','/devlabs/lib/code-runner.mjs'],{input:'{}'}),/执行中断/);
  const [execution,cleanup]=commands;
  assert.ok(execution.args.includes('none'));
  for (const flag of ['--read-only','--pids-limit','--memory','--cpus','--user','--cap-drop']) assert.ok(execution.args.includes(flag));
  assert.ok(execution.args.includes('type=bind,source=/devlabs/lib,target=/engine,readonly'));
  assert.ok(execution.args.includes('/engine/code-runner.mjs'));
  assert.deepEqual(cleanup.args,['rm','-f',execution.args[execution.args.indexOf('--name')+1]]);
  await assert.rejects(run(['app.cjs'],{cwd:'/workspace'}),/只允许运行社团项目/);
});
