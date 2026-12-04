import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {inspectPracticeEnvironment} from './practice-environment.mjs';

const commonHttp=['lib/local-http-exercise.mjs','lib/practice-runtime-diagnostic.mjs','lib/local-command.mjs'];
const dependencies={
 'order-launch':['templates/order-launch/start.mjs','templates/order-launch/store.mjs','lib/local-command.mjs'],
 'order-api':['templates/order-api/start.mjs','lib/order-api-contract.mjs'],
 'order-file':['templates/order-file/start.mjs','templates/order-file/atomic.mjs','lib/order-file-contract.mjs','lib/local-command.mjs'],
 'order-trace':['templates/order-trace/start.mjs','templates/order-trace/journal.mjs','lib/local-command.mjs'],
 'order-write':['templates/order-write/start.mjs','templates/order-write/ledger.mjs','lib/order-write-runtime.mjs',...commonHttp],
 'order-lifecycle':['templates/order-lifecycle/start.mjs','templates/order-lifecycle/ledger.mjs',...commonHttp],
 'order-batch':['templates/order-batch/start.mjs','templates/order-lifecycle/ledger.mjs','lib/order-batch-contract.mjs',
  'lib/order-lifecycle-contract.mjs',...commonHttp],
 'order-reconciliation':['templates/order-reconciliation/start.mjs','templates/order-reconciliation/storage.mjs',
  'lib/order-reconciliation-contract.mjs',...commonHttp],
 'order-outbox':['templates/order-outbox/start.mjs','templates/order-outbox/storage.mjs',...commonHttp],
 'inventory-rust':['templates/inventory-rust/start.mjs','templates/inventory-rust/main.rs','templates/inventory-rust/Cargo.toml',
  'templates/inventory-rust/Cargo.lock','lib/inventory-port-cases.mjs',...commonHttp]
};

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function practiceRulesetFingerprint(track,read=name=>fs.readFile(new URL('../'+name,import.meta.url))){
 if(!Object.hasOwn(dependencies,track))throw new Error('未知工程练习。');
 const files=[`lib/${track}-verify.mjs`,...dependencies[track]].sort();
 const sources=await Promise.all(files.map(async name=>[name,hash(await read(name))]));
 return hash(JSON.stringify(sources));
}

export async function inspectPracticeTrackEnvironment(track){
 return inspectPracticeEnvironment({ruleset:await practiceRulesetFingerprint(track)});
}
