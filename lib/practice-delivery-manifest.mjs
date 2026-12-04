import {createHash} from 'node:crypto';
import {practiceCatalog} from './practice-journey.mjs';
import {publicPracticeEnvironment} from './practice-environment.mjs';

export const practiceDeliveryPackageFormat='devlabs-order-practice-delivery-1';
export const practiceBundleLimit=24*1024*1024;
const commitId=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const sha256=/^[a-f0-9]{64}$/;
const receiptId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sourceFile=/^[a-z][a-z-]{0,40}\.(?:mjs|rs)$/;
const ruleId=/^[a-z0-9][a-z0-9-]{0,80}$/;

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const date=value=>typeof value==='string'&&value.length<=30&&Number.isFinite(Date.parse(value));
const text=(value,pattern)=>typeof value==='string'&&pattern.test(value);

function exactFields(value,keys){
 return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}

function check(condition,message){
 if(!condition)throw new Error(message);
}

export function createPracticeDeliveryManifest(delivery,integrity,bytes,{now=Date.now(),checks=[]}={}){
 check(integrity?.status==='verified'&&delivery?.status==='bound'&&delivery.assessment&&Buffer.isBuffer(bytes),
  '请先核对已登记的交付及其验收回执。');
 const environment=publicPracticeEnvironment(delivery.assessment.environment);
 const manifest={
  format:practiceDeliveryPackageFormat,createdAt:new Date(now).toISOString(),
  delivery:{
   track:delivery.track,id:delivery.id,lab:delivery.lab,commit:delivery.commit,at:delivery.at,
   assessment:{id:delivery.assessment.id,at:delivery.assessment.at,revision:delivery.assessment.revision,
    checks:checks.map(({rule,passed})=>({rule,passed})),...(environment?{environment}:{})}
  },
  git:{baseline:integrity.baseline,editable:integrity.filename},
  bundle:{name:'practice.bundle',bytes:bytes.length,sha256:digest(bytes),base64:bytes.toString('base64')}
 };
 validatePracticeDeliveryManifest(manifest);
 return manifest;
}

export function validatePracticeDeliveryManifest(manifest){
 check(exactFields(manifest,['format','createdAt','delivery','git','bundle'])&&
  manifest.format===practiceDeliveryPackageFormat&&date(manifest.createdAt),'订单练习交付包格式无效。');
 const {delivery,git,bundle}=manifest;
 check(exactFields(delivery,['track','id','lab','commit','at','assessment'])&&typeof delivery.track==='string'&&
  Object.hasOwn(practiceCatalog,delivery.track)&&delivery.lab===practiceCatalog[delivery.track].labs.at(-1).id&&
  text(delivery.commit,commitId)&&delivery.id===delivery.track+':'+delivery.commit&&date(delivery.at),
  '交付记录和练习标识不一致。');
 const {assessment}=delivery;
 const fields=['id','at','revision','checks'];
 if(assessment&&Object.hasOwn(assessment,'environment')){
  fields.push('environment');
  const original=assessment.environment;
  const portable=publicPracticeEnvironment(original);
  check(portable&&exactFields(original,Object.keys(portable))&&
   Object.keys(portable).every(key=>original[key]===portable[key]),'验收运行环境字段无效。');
 }
 check(exactFields(assessment,fields)&&text(assessment.id,receiptId)&&date(assessment.at)&&
  Date.parse(assessment.at)<=Date.parse(delivery.at)&&text(assessment.revision,sha256)&&Array.isArray(assessment.checks)&&
  assessment.checks.length<=100&&assessment.checks.every(check=>exactFields(check,['rule','passed'])&&
   text(check.rule,ruleId)&&check.passed===true),'验收回执格式无效。');
 check(exactFields(git,['baseline','editable'])&&text(git.baseline,commitId)&&git.baseline.length===delivery.commit.length&&
  git.baseline!==delivery.commit&&text(git.editable,sourceFile),'Git 基线或受检文件无效。');
 check(exactFields(bundle,['name','bytes','sha256','base64'])&&bundle.name==='practice.bundle'&&
  Number.isSafeInteger(bundle.bytes)&&bundle.bytes>0&&bundle.bytes<=practiceBundleLimit&&text(bundle.sha256,sha256)&&
  typeof bundle.base64==='string'&&bundle.base64.length===Math.ceil(bundle.bytes/3)*4,'Git bundle 文件清单无效。');
 const bytes=Buffer.from(bundle.base64,'base64');
 check(bytes.length===bundle.bytes&&bytes.toString('base64')===bundle.base64&&digest(bytes)===bundle.sha256,
  'Git bundle 内容与 SHA-256 校验值不一致。');
 return bytes;
}
