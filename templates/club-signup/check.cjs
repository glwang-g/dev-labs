const assert = require('node:assert/strict');
const { signupCases, cancelCases } = require('./cases.cjs');
const regression = require('./regression.json');

for (const [name, cases] of [['signUp', signupCases], ['cancel', [...cancelCases, regression]]]) {
  for (const { name: caseName, args, expected } of cases) {
    // Like the web runner, start each case with fresh inputs and module state.
    delete require.cache[require.resolve('./signup.cjs')];
    const implementation = require('./signup.cjs')[name];
    assert.deepEqual(implementation(...structuredClone(args)), expected, caseName);
  }
}
console.log('全部报名、取消和学员自建回归用例通过');
