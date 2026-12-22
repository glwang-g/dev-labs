import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { stageQuestions } from '../lib/route-catalog.mjs';
import { runFeedbackMarkup } from '../public/run-feedback.js';

test('S1 buildReport grading rejects implementations that omit declared validation rules', () => {
  const question = stageQuestions('S1').at(-1);
  const correct = `function buildReport(records){if(!Array.isArray(records))throw new TypeError();let total=0,rejected=0;const byCustomer=Object.create(null);for(const row of records){if(!row||typeof row.customer!=='string'||!Number.isSafeInteger(row.amount)||row.amount<0||!['paid','cancelled'].includes(row.status)){rejected++;continue;}if(row.status==='paid'){total+=row.amount;byCustomer[row.customer]=(byCustomer[row.customer]||0)+row.amount;}}return {total,byCustomer,rejected};}`;
  const accepts = code => {
    const run = spawnSync(process.execPath, ['lib/code-runner.mjs'], {
      input: JSON.stringify({ code, fn: question.fn, cases: question.cases }),
      encoding: 'utf8'
    });
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    return !result.error && result.results.every(check => {
      try {
        assert.deepEqual(check.actual, check.expected);
        return true;
      } catch {
        return false;
      }
    });
  };

  assert.equal(accepts(correct), true);
  for (const omitted of [
    "typeof row.customer!=='string'||",
    "!Number.isSafeInteger(row.amount)||",
    'row.amount<0||',
    "||!['paid','cancelled'].includes(row.status)"
  ]) {
    assert.equal(accepts(correct.replace(omitted, '')), false, omitted);
  }
  assert.equal(accepts(correct.replace('if(!Array.isArray(records))throw new TypeError();', '')), false);
});

test('run feedback preserves readable counterexamples and escapes learner output', () => {
  const markup = runFeedbackMarkup({
    passed: false,
    questionId: 'review-question',
    checks: [{
      name: '混合状态',
      passed: false,
      input: [[{ amount: 5, status: 'paid' }]],
      expected: 5,
      actual: '<script>bad()</script>'
    }]
  }, { question: { id: 'review-question', kind: 'function', knowledge: { topics: [] } } });

  for (const label of ['混合状态', '调用参数', '预期结果', '实际结果']) assert.ok(markup.includes(label));
  assert.ok(markup.includes('&lt;script&gt;'));
  assert.equal(markup.includes('<script>'), false);
});
