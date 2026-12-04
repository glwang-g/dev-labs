import assert from 'node:assert/strict';
import {test} from 'node:test';
import {comparePracticeEnvironment,inspectPracticeEnvironment,publicPracticeEnvironment} from '../lib/practice-environment.mjs';
import {practiceRulesetFingerprint} from '../lib/practice-ruleset.mjs';
import {practiceCatalog} from '../lib/practice-journey.mjs';

test('engineering environment evidence includes only supported version and ruleset fields',async()=>{
 const environment=await inspectPracticeEnvironment({
  node:'25.8.0',ruleset:'a'.repeat(64),command:async()=>({code:0,output:'git version 2.50.1 (Apple Git-155)\n'})
 });
 assert.deepEqual(environment,{format:'devlabs-practice-environment-1',node:'25.8.0',git:'2.50.1',ruleset:'a'.repeat(64)});
 assert.deepEqual(publicPracticeEnvironment({...environment,path:'/Users/local/.git',node:'25.8.0 /Users/private'}),
  {...environment,node:null});
 assert.equal((await inspectPracticeEnvironment({command:async()=>({code:127,output:'/Users/private/git'})})).git,null);
});

test('historical comparisons distinguish changed values and fields the original receipt never recorded',async()=>{
 const before=await inspectPracticeEnvironment({
  node:'25.8.0',command:async()=>({code:0,output:'git version 2.50.1\n'})
 });
 const after={...before,git:'2.51.0',ruleset:'b'.repeat(64)};
 assert.deepEqual(comparePracticeEnvironment(before,after).map(({field,status})=>[field,status]),
  [['node','same'],['git','changed'],['ruleset','unrecorded']]);
 assert.ok(comparePracticeEnvironment(null,after).every(item=>item.status==='unrecorded'));
});

test('ruleset fingerprints cover canonical verifiers and their support without reading learner files',async()=>{
 const values=await Promise.all(Object.keys(practiceCatalog).map(track=>practiceRulesetFingerprint(track)));
 assert.ok(values.every(value=>/^[a-f0-9]{64}$/.test(value)));
 assert.equal(new Set(values).size,values.length);
 const touched=[];
 const before=await practiceRulesetFingerprint('order-batch',async name=>{touched.push(name);return name;});
 assert.ok(touched.includes('lib/order-batch-verify.mjs'));
 assert.ok(touched.includes('templates/order-lifecycle/ledger.mjs'));
 assert.ok(touched.every(name=>!name.endsWith('README.md')&&!name.includes('.devlabs')));
 const after=await practiceRulesetFingerprint('order-batch',async name=>name.endsWith('ledger.mjs')?'changed support':name);
 assert.notEqual(after,before);
});
