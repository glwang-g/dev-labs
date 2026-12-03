import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createPracticeDeliveryManifest,practiceBundleLimit,validatePracticeDeliveryManifest} from '../lib/practice-delivery-manifest.mjs';

const delivery={
 status:'bound',track:'order-batch',lab:'overlap',id:'order-batch:'+'a'.repeat(40),
 commit:'a'.repeat(40),at:'2026-12-03T08:03:00.000Z',directory:'/Users/private/archive',
 assessment:{id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',at:'2026-12-03T08:00:00.000Z',revision:'b'.repeat(64),localNotes:'private'}
};
const integrity={status:'verified',baseline:'c'.repeat(40),filename:'batch.mjs',source:'stored only in the Git bundle'};
const bytes=Buffer.from('bundle bytes fixture');
const pack=()=>createPracticeDeliveryManifest(delivery,integrity,bytes);

test('portable delivery manifest retains the precise receipt and Git revision and excludes local metadata',()=>{
 const manifest=pack();
 assert.equal(manifest.delivery.commit,delivery.commit);
 assert.equal(manifest.delivery.assessment.id,delivery.assessment.id);
 assert.deepEqual(validatePracticeDeliveryManifest(manifest),bytes);
 assert.equal(JSON.stringify(manifest).includes('/Users/private'),false);
 assert.equal(JSON.stringify(manifest).includes('localNotes'),false);
 assert.throws(()=>createPracticeDeliveryManifest({...delivery,status:'receipt-mismatch'},integrity,bytes),/先核对/);
});

test('delivery manifest detects inconsistent identifiers, file bounds and damaged content before Git is invoked',()=>{
 const original=pack();
 assert.throws(()=>validatePracticeDeliveryManifest({...original,delivery:{...original.delivery,lab:'preview'}}),/标识/);
 assert.throws(()=>validatePracticeDeliveryManifest({...original,git:{...original.git,editable:'../batch.mjs'}}),/文件无效/);
 assert.throws(()=>validatePracticeDeliveryManifest({...original,bundle:{...original.bundle,bytes:practiceBundleLimit+1}}),/文件清单/);
 const changed=Buffer.alloc(bytes.length,0).toString('base64');
 assert.throws(()=>validatePracticeDeliveryManifest({...original,bundle:{...original.bundle,base64:changed}}),/不一致/);
 assert.throws(()=>validatePracticeDeliveryManifest({...original,bundle:{...original.bundle,base64:' '.repeat(changed.length)}}),/不一致/);
});

test('portable package exports a historical commit, verifies exact objects and restores working evidence in a new directory',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-portable-orders-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo');
 const restored=path.join(directory,'restored');
 const packet=path.join(directory,'packet.json');
 const report=path.join(directory,'report.json');
 const invoke=promisify(execFile);
 const run=async(tool,...args)=>{
  const file=fileURLToPath(new URL('../tools/'+tool+'.mjs',import.meta.url));
  const {stdout}=await invoke(process.execPath,[file,...args],{timeout:20000,maxBuffer:2*1024*1024});
  return JSON.parse(stdout);
 };
 const batch=(...args)=>run('order-batch',...args);
 const portable=(...args)=>run('practice-delivery',...args);
 const refs=async()=> (await invoke('git',['for-each-ref','--format=%(refname) %(objectname)'],{cwd:root})).stdout;
 await batch('prepare',root);
 const opened=await batch('lab',root,'overlap');
 const code=path.join(opened.directory,'batch.mjs');
 const solution=await fs.readFile(new URL('../lib/order-batch-contract.mjs',import.meta.url),'utf8');
 await fs.writeFile(code,solution);
 await batch('save',opened.directory);
 const first=await batch('assess',opened.directory);
 const registered=await batch('deliver',opened.directory);
 const identifier='order-batch:'+registered.commit;
 await fs.writeFile(code,solution+'\n// Unrelated newer work\n');
 const newer=await batch('save',opened.directory);
 await fs.writeFile(code,'// Uncommitted learner note\n');
 await fs.writeFile(path.join(opened.directory,'data','orders.json'),'learner data sentinel');
 const before=await refs();
 const manifest=await portable('export',root,identifier);
 assert.equal(manifest.delivery.commit,registered.commit);
 assert.deepEqual(manifest.delivery.assessment.checks,first.checks);
 assert.equal(await refs(),before);
 assert.equal(await fs.readFile(code,'utf8'),'// Uncommitted learner note\n');
 await fs.writeFile(packet,JSON.stringify(manifest));
 const check=await portable('verify',packet,'--report',report);
 assert.equal(check.integrity,'verified');
 assert.equal(check.bundle.base64,undefined);
 assert.deepEqual(JSON.parse(await fs.readFile(report,'utf8')),check);
 await assert.rejects(portable('verify',packet,'--report',report),/EEXIST/);

 const occupied=path.join(directory,'occupied');
 await fs.mkdir(occupied);
 await fs.writeFile(path.join(occupied,'untouched'),'sentinel');
 await assert.rejects(portable('restore',packet,occupied),/EEXIST/);
 assert.equal(await fs.readFile(path.join(occupied,'untouched'),'utf8'),'sentinel');
 const wrongPath=path.join(directory,'wrong.json');
 await fs.writeFile(wrongPath,JSON.stringify({...manifest,delivery:{
  ...manifest.delivery,id:'order-batch:'+newer.commit,commit:newer.commit
 }}));
 await assert.rejects(portable('restore',wrongPath,restored),/引用与交付清单不一致/);
 await assert.rejects(fs.lstat(restored),/ENOENT/);
 const garbage=Buffer.from('not a git bundle');
 await fs.writeFile(wrongPath,JSON.stringify({...manifest,bundle:{
  ...manifest.bundle,bytes:garbage.length,sha256:createHash('sha256').update(garbage).digest('hex'),
  base64:garbage.toString('base64')
 }}));
 await assert.rejects(portable('verify',wrongPath),/Git 对象检查未完成/);
 await fs.writeFile(wrongPath,JSON.stringify({...manifest,delivery:{
  ...manifest.delivery,assessment:{...manifest.delivery.assessment,revision:'d'.repeat(64)}
 }}));
 await assert.rejects(portable('verify',wrongPath),/受检文件与验收摘要不一致/);

 assert.equal((await portable('restore',packet,restored)).restored,true);
 const evidence=await batch('evidence',restored);
 assert.equal(evidence.records.find(entry=>entry.mode==='assessment').id,first.id);
 assert.equal(evidence.records.find(entry=>entry.mode==='delivery').assessment,first.id);
 await assert.rejects(invoke('git',['cat-file','-t',newer.commit],{cwd:restored}));
 const final=await batch('lab',restored,'overlap');
 assert.equal(await fs.readFile(path.join(final.directory,'batch.mjs'),'utf8'),solution);
 assert.deepEqual(await fs.readdir(path.join(final.directory,'data')),[]);
 const review=await portable('review',restored,identifier);
 assert.equal(review.status,'passed');
 assert.equal(review.commit,registered.commit);
 assert.equal(await fs.readFile(path.join(opened.directory,'data','orders.json'),'utf8'),'learner data sentinel');
});
