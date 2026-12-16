import {guidedPractice} from './curriculum.mjs';
import club from '../templates/club-signup/signup.cjs';
import inventory from '../templates/inventory-transfer/store-broken.cjs';

const {signUp,cancel}=club;
const {createInventory}=inventory;

function cancelAndPromote(event, name) {
  const after = cancel(event, name);
  return [...after.confirmed, ...after.waiting.slice(0, 1)];
}

function stockAfterRelease(repeats) {
  const store = createInventory({paper: 12});
  store.reserve('practice-order', [{sku: 'paper', quantity: 3}]);
  for (let i = 0; i < repeats; i++) store.release('practice-order');
  return store.snapshot().paper;
}

const exampleSources = {
  signup:signUp.toString(),
  repair:signUp.toString(),
  cancel:[cancel, cancelAndPromote].map(fn=>fn.toString()).join('\n\n'),
  release:[createInventory, stockAfterRelease].map(fn=>fn.toString()).join('\n\n')
};

const repairComparisons = {
  '<': (attendees, capacity) => attendees < capacity,
  '<=': (attendees, capacity) => attendees <= capacity,
  '===': (attendees, capacity) => attendees === capacity
};

function runSignupRepair(operator) {
  const compare=repairComparisons[operator];
  const checks=[
    {label:'还剩多个名额（1 / 3）',capacity:3,expected:'正式名单'},
    {label:'最后一个名额（1 / 2）',capacity:2,expected:'正式名单'},
    {label:'已经满员（1 / 1）',capacity:1,expected:'候补名单'}
  ].map(({label,capacity,expected})=>{
    const confirmed=['阿青'];
    const waiting=[];
    (compare(confirmed.length+1,capacity)?confirmed:waiting).push('小林');
    const actual=confirmed.includes('小林')?'正式名单':'候补名单';
    return {label,expected,actual};
  });
  return {checks,passed:checks.every(check=>check.actual===check.expected)};
}

export function inventoryPracticeAvailable(state) {
  return Boolean(state.inventoryProject?.commit&&(!state.inventoryRepair||state.inventoryRepair.commit));
}

function run(example, scenario) {
  if (example==='signup') {
    const event={capacity:scenario.capacity,confirmed:['阿青'],waiting:[]};
    const result=signUp(event,'小林');
    return {
      expected:event.confirmed.length<event.capacity?'正式名单':'候补名单',
      actual:result.confirmed.includes('小林')?'正式名单':'候补名单',
      actualLists:{confirmed:result.confirmed,waiting:result.waiting},
      detail:'如果还有一个名额，报名后人数可以刚好等于容量。'
    };
  }
  if (example==='cancel') {
    const event={capacity:2,confirmed:['阿青','小林'],waiting:['小周']};
    const confirmed=cancelAndPromote(event,scenario.name);
    return {
      expected:event.confirmed.includes(scenario.name)?'递补':'不递补',
      actual:confirmed.includes('小周')?'递补':'不递补',
      detail:'只有正式名额真的空出来时才递补。比较两种情况，找出哪一次运行能证明这条规则被破坏。'
    };
  }
  if (example!=='release') throw new Error('示例程序配置有误。');
  return {expected:12,actual:stockAfterRelease(scenario.repeats),detail:scenario.repeats===1?
    '第一次撤销验证预留的库存能归还。':'第二次撤销验证同一笔预留只归还一次。'};
}

export function handleGuidedPractice(state,body) {
  const id=body.exercise;
  const exam=state.route?.exam;
  const clubStep=state.clubProject?.step;
  const supported=id==='signup-capacity'?clubStep===0:id==='cancel-counterexample'?clubStep===1:
    id==='release-regression'&&inventoryPracticeAvailable(state);
  if (!supported||(exam&&!exam.finished&&!exam.paused)) throw new Error('请回到对应的训练环节再打开小练习。');
  const result=guidedPracticeResult(body);
  if(body.action==='run')(state.guidedPractice||=[]).push(result);
  return result;
}

export function guidedPracticeResult(body) {
  const id=body.exercise;
  const {title,brief,concept,example,options,cases}=guidedPractice[id];
  if (body.action==='open') return {
    title,brief,concept,options,cases:cases.map(({id,label})=>({id,label})),
    exampleSource:exampleSources[example]
  };
  const scenario=cases.find(item=>item.id===body.caseId);
  const prediction=body.prediction;
  if (body.action!=='run'||!scenario||(options?!options.includes(prediction):!Number.isSafeInteger(prediction)||prediction<0)) {
    throw new Error(example==='repair'?'请从给出的比较符号中选择一项。':'请先选择情景，并填写按规则应得的结果。');
  }
  const result=example==='repair'?runSignupRepair(prediction):run(example,scenario);
  return {exercise:id,scenario:scenario.id,prediction,...result,at:new Date().toISOString()};
}

export function guidedPracticeProgress(id, attempts) {
  const {cases,takeaway,example}=guidedPractice[id];
  const caseResults=cases.map(({id:scenario})=>{
    const attempt=attempts.find(item=>item.exercise===id&&item.scenario===scenario);
    if(!attempt)return {id:scenario,status:'pending'};
    const passed=example==='repair'?attempt.passed:attempt.prediction===attempt.expected;
    return {id:scenario,status:passed?'passed':'retry'};
  });
  const passed=caseResults.every(item=>item.status==='passed');
  return {cases:caseResults,passed,...(passed?{takeaway}:{})};
}
