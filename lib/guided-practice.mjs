import {guidedPractice} from './curriculum.mjs';
import club from '../templates/club-signup/signup.cjs';
import inventory from '../templates/inventory-transfer/store-broken.cjs';

export function inventoryPracticeAvailable(state) {
  return Boolean(state.inventoryProject?.commit&&(!state.inventoryRepair||state.inventoryRepair.commit));
}

function run(id, scenario) {
  if (id==='signup-capacity') {
    const event={capacity:scenario.capacity,confirmed:['阿青'],waiting:[]};
    const result=club.signUp(event,'小林');
    return {
      expected:event.confirmed.length<event.capacity?'正式名单':'候补名单',
      actual:result.confirmed.includes('小林')?'正式名单':'候补名单',
      detail:'如果还有一个名额，报名后人数可以刚好等于容量。'
    };
  }
  if (id==='cancel-counterexample') {
    const event={capacity:2,confirmed:['阿青','小林'],waiting:['小周']};
    const after=club.cancel(event,scenario.name);
    // This practice compares an intentionally unconditional promotion with the cancellation contract.
    const confirmed=[...after.confirmed,...after.waiting.slice(0,1)];
    return {
      expected:event.confirmed.includes(scenario.name)?'递补':'不递补',
      actual:confirmed.includes('小周')?'递补':'不递补',
      detail:'只有正式名额真的空出来时才递补。比较两种情况，找出哪一次运行能证明这条规则被破坏。'
    };
  }
  const store=inventory.createInventory({paper:12});
  store.reserve('practice-order',[{sku:'paper',quantity:3}]);
  for (let i=0;i<scenario.repeats;i++) store.release('practice-order');
  return {expected:12,actual:store.snapshot().paper,detail:scenario.repeats===1?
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
  const {title,brief,options,cases}=guidedPractice[id];
  if (body.action==='open') return {title,brief,options,cases:cases.map(({id,label})=>({id,label}))};
  const scenario=cases.find(item=>item.id===body.caseId);
  const prediction=body.prediction;
  if (body.action!=='run'||!scenario||(options?!options.includes(prediction):!Number.isSafeInteger(prediction)||prediction<0)) {
    throw new Error('请先选一种情况，并填写预测。');
  }
  const result=run(id,scenario);
  return {exercise:id,scenario:scenario.id,prediction,...result,at:new Date().toISOString()};
}
