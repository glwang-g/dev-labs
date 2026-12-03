import {randomInt,randomUUID} from 'node:crypto';
import {makeQuestion,units} from './route-catalog.mjs';

const settle=(channel,cents,state='cleared')=>({channel,money:{cents},state});
const placed=(team,cents,status='closed')=>({team,payment:{cents,status}});
const makeCase=(name,args,expected,unitId,...skills)=>({name,args,expected,skillKeys:skills.map(i=>unitId+':'+i)});
const coding=(fn,brief,starter,cases,variant,concepts)=>({
 kind:'function',fn,brief,starter,cases,variant,concepts
});

function valueQuestions(quantity) {
 const snippets=[
  [`let next = ${quantity};\nlet shown = next;\nnext = shown - 3;\nshown += next;\nconsole.log(shown - next);`,quantity],
  [`let quota = ${quantity};\nquota -= 6;\nquota *= 2;\nconsole.log(quota + 3);`,(quantity-6)*2+3],
  [`let code = "${quantity}";\ncode += 2;\nconst suffix = 4 + 1;\nconsole.log(code + "-" + suffix);`,quantity+'2-5'],
  [`let copies = ${quantity};\nconst printed = copies++;\nconsole.log(copies + ":" + printed);`,quantity+1+':'+quantity]
 ];
 return snippets.map(([starter,expected],variant)=>({kind:'predict',starter,expected:String(expected),variant,concepts:[variant],
  brief:'追踪状态更新并填写 console.log 实际打印的文本。'}));
}

function aggregateQuestions(amount) {
 const test=(label,input,expected,...skills)=>makeCase(label,[input],expected,'aggregate',...skills);
 return [
  coding('batchTotals','实现 batchTotals(batches)。batches 是数组，每批是数组。行的结构为 {team, payment:{cents,status}}。只累计 status 为 closed 的行，返回 {total,count}。零金额也计作一行。',
   'function batchTotals(batches) {\n  // 在这里实现\n}',[
    test('跨批累计',[[placed('a',amount),placed('a',90,'open')],[placed('b',2)]],{total:amount+2,count:2},0),
    test('零金额计一笔',[[],[placed('a',0)]],{total:0,count:1},2),
    test('无完成付款',[[placed('a',2,'open')],[]],{total:0,count:0},0,2)
   ],0,[0,2]),
  coding('groupBatches','实现 groupBatches(batches)。每批是数组，行的结构为 {team,payment:{cents,status}}。按 team 累计 closed 付款金额，未完成行不建立分组。team 是任意字符串。返回对象。',
   'function groupBatches(batches) {\n  // 在这里实现\n}',[
    test('重复分组来自不同批次',[[placed('north',amount)],[placed('north',4),placed('south',3)]],{north:amount+4,south:3},1),
    test('任意团队名',[[placed('__proto__',0),placed('skip',8,'open')]],JSON.parse('{"__proto__":0}'),1,0),
    test('空批次',[[]],{},1)
   ],1,[1]),
  coding('buildBatchReport','实现 closedRows(batches)、countTeams(rows) 和 buildBatchReport(batches)。closedRows 返回所有已完成付款行组成的扁平数组，按原顺序排列。countTeams 返回按 team 分组的完成笔数。buildBatchReport 必须依次调用两个辅助函数，返回 {rows, byTeam}。',
   'function closedRows(batches) {\n  // 在这里实现\n}\nfunction countTeams(rows) {\n  // 在这里实现\n}\nfunction buildBatchReport(batches) {\n  // 在这里实现\n}',[
    {...test('跨批提取完成行',[[placed('a',amount,'open')],[placed('b',2)]],[placed('b',2)],3),fn:'closedRows'},
    {...test('同团队按笔数统计',[placed('b',8),placed('b',1)],{b:2},3),fn:'countTeams'},
    test('组合空报表',[],{rows:[],byTeam:{}},3),
    {...test('组合时调用两个辅助函数',[[placed('a',amount)]],{rows:[placed('probe',4)],byTeam:{probe:1}},3),
     dependencies:{closedRows:[placed('probe',4)],countTeams:{probe:1}},
     dependencyArgs:{countTeams:[[placed('probe',4)]]}}
   ],3,[3])
 ];
}

function validationQuestions(amount) {
 const test=(label,input,expected,...skills)=>makeCase(label,[input],expected,'validation',...skills);
 const invalidInput={...test('非数组拒绝',{rows:[]},{throws:'TypeError'},3),throws:'TypeError'};
 return [
  coding('settledCount','实现 settledCount(rows)。rows 必须是数组，否则抛出 TypeError。一行必须是对象，具有字符串 channel、state 为 cleared，且 money.cents 是非负安全整数，才计为一笔。非法行跳过。零金额计一笔。',
   'function settledCount(rows) {\n  // 在这里实现\n}',[
    test('缺字段与嵌套对象', [null,{channel:'a',state:'cleared',money:null},{money:{cents:2},state:'cleared'},settle('a',amount)],1,0),
    test('边界与类型', [settle('a',Number.MAX_SAFE_INTEGER+1),settle('a','1'),settle('a',Number.MAX_SAFE_INTEGER)],1,1),
    test('状态与零金额', [settle('a',0),settle('b',8,'held')],1,2),invalidInput
   ],0,[0,1,2,3]),
  coding('invalidChannels','实现 invalidChannels(rows)。rows 必须是数组，否则抛出 TypeError。行具有字符串 channel、state 为 cleared 或 held，且 money.cents 为非负安全整数时有效。返回所有无效行的下标数组，按原顺序排列。',
   'function invalidChannels(rows) {\n  // 在这里实现\n}',[
    test('原始下标与形状',[settle('a',amount),null,{...settle('b',0),channel:false},settle('b',0,'held')],[1,2],0,2),
    test('数值边界与未知状态',[settle('x',-1),settle('x',Number.MAX_SAFE_INTEGER),settle('x',2,'unknown'),
     settle('x',Number.MAX_SAFE_INTEGER+1)],[0,2,3],1,2),invalidInput,
    test('空数组',[],[],3)
   ],1,[0,1,2,3])
 ];
}

const makers={values:valueQuestions,aggregate:aggregateQuestions,validation:validationQuestions};
export function retentionQuestions(unitId) {
 if(unitId==='debug')return Array.from({length:4},(_,index)=>makeQuestion(unitId,index,'delayed'));
 if(!Object.hasOwn(makers,unitId))throw new Error('本单元暂未开放结构迁移复测。');
 const seed=randomInt(20,90);
 return makers[unitId](seed).map(({concepts,...question})=>({...question,
  id:randomUUID(),unitId,stage:units.find(unit=>unit.id===unitId).stage,mode:'delayed',
  retentionVersion:1,contentRevision:unitId==='values'?1:2,caseSeed:seed,createdAt:new Date().toISOString(),
  skillKeys:concepts.map(index=>unitId+':'+index)
 }));
}
