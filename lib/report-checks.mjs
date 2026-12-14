const paid = (amount, customer = 'Ada') => ({ amount, customer, status: 'paid' });

// Grading cases are independent of the examples shown in task-guidance.mjs.
export function buildReportCases(amount) {
  return [
    { name: '空输入', args: [[]], expected: { total: 0, byCustomer: {}, rejected: 0 } },
    {
      name: '混合业务与无效记录', skillKeys: ['validation:0', 'validation:1', 'validation:2'],
      args: [[paid(amount), paid(3), paid(5, 'Lin'), { ...paid(100), status: 'cancelled' }, null, paid(-2)]],
      expected: { total: amount + 8, byCustomer: { Ada: amount + 3, Lin: 5 }, rejected: 2 }
    },
    {
      name: '客户名必须是字符串', skillKeys: ['validation:0'],
      args: [[paid(9, 42), paid(9, null), paid(9, {}), { amount: 9, status: 'paid' }, paid(amount, '')]],
      expected: { total: amount, byCustomer: { '': amount }, rejected: 4 }
    },
    {
      name: '金额必须是非负安全整数', skillKeys: ['validation:1'],
      args: [[paid('2'), paid(2.5), paid(-1), paid(Number.MAX_SAFE_INTEGER + 1), paid(null), paid(0, 'Zero'), paid(Number.MAX_SAFE_INTEGER)]],
      expected: { total: Number.MAX_SAFE_INTEGER, byCustomer: { Ada: Number.MAX_SAFE_INTEGER, Zero: 0 }, rejected: 5 }
    },
    {
      name: '未知或缺失状态计入拒绝数', skillKeys: ['validation:2'],
      args: [[{ ...paid(9), status: 'pending' }, { ...paid(9), status: '' }, { amount: 9, customer: 'Ada' }, paid(amount)]],
      expected: { total: amount, byCustomer: { Ada: amount }, rejected: 3 }
    },
    {
      name: '合法取消不建条目，非法取消仍须拒绝', skillKeys: ['validation:0', 'validation:1', 'validation:2'],
      args: [[{ ...paid(9, 'Cancelled'), status: 'cancelled' }, { ...paid(-1), status: 'cancelled' }, { ...paid(9, 42), status: 'cancelled' }]],
      expected: { total: 0, byCustomer: {}, rejected: 2 }
    },
    {
      name: '跳过非对象及缺少字段的记录', skillKeys: ['validation:0'],
      args: [[null, false, 7, 'paid', [], {}, paid(amount)]],
      expected: { total: amount, byCustomer: { Ada: amount }, rejected: 6 }
    },
    {
      name: '特殊客户名也能累计', skillKeys: ['validation:0', 'validation:2'],
      args: [[paid(amount, '__proto__'), paid(3, '__proto__'), paid(0, 'constructor')]],
      expected: { total: amount + 3, byCustomer: JSON.parse(`{"__proto__":${amount + 3},"constructor":0}`), rejected: 0 }
    },
    ...['bad', null, 3, {}, { length: 0 }].map(value => ({
      name: `非数组输入抛出 TypeError：${JSON.stringify(value)}`, skillKeys: ['validation:3'],
      args: [value], throws: 'TypeError', expected: { throws: 'TypeError' }
    }))
  ];
}
