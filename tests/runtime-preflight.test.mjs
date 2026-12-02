import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectPython} from '../lib/runtime-preflight.mjs';

test('Python preflight distinguishes a runnable interpreter, an old version, and a startup failure',async()=>{
  const respond=async (code,output)=>inspectPython(async (bin,args,options)=>{
    assert.equal(bin,'python3');
    assert.ok(args.includes('-I'));
    assert.equal(options.timeout,2500);
    return {code,output};
  });
  assert.deepEqual(await respond(0,'3.10.0\n'),{status:'ready',minimum:'3.10',version:'3.10.0'});
  assert.deepEqual(await respond(0,'3.9.21\n'),{status:'unsupported',minimum:'3.10',version:'3.9.21'});
  assert.deepEqual(await respond(1,'spawn python3 ENOENT'),{status:'unavailable',minimum:'3.10',version:null});
  assert.deepEqual(await respond(null,'执行超时'),{status:'unavailable',minimum:'3.10',version:null});
});
