'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows yields zero totals', () => {
  const result = summarizeLedger([]);
  assert.deepStrictEqual(result, { rows_total: 0, cost_total_usd: 0, rows_unknown_cost: 0 });
});

test('rows with numeric costs are summed', () => {
  const rows = [
    { cost_usd: 0.002345 },
    { cost_usd: 1.5 },
    { cost_usd: 2.25 },
  ];
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 3);
  assert.strictEqual(result.cost_total_usd, 3.752345);
  assert.strictEqual(result.rows_unknown_cost, 0);
});

test('mixing numeric and missing/null cost_usd only sums numerics', () => {
  const rows = [
    { cost_usd: 0.1 },
    { task: 'no cost field' },
    { cost_usd: null },
    { cost_usd: 4 },
    { cost_usd: undefined },
  ];
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 5);
  assert.strictEqual(result.cost_total_usd, 4.1);
  assert.strictEqual(result.rows_unknown_cost, 3);
  // Identity: unknown-cost rows + numeric-cost rows == rows_total.
  assert.strictEqual(result.rows_total - result.rows_unknown_cost, 2);
});

test('non-numeric costs are counted as unknown, never summed as zero', () => {
  const rows = [
    { cost_usd: 'n/a' },
    { cost_usd: 0.75 },
    { cost_usd: NaN },
  ];
  const result = summarizeLedger(rows);
  assert.deepStrictEqual(result, { rows_total: 3, cost_total_usd: 0.75, rows_unknown_cost: 2 });
});

test('cost_total_usd is rounded to 6 decimals', () => {
  const rows = [
    { cost_usd: 0.0000001 },
    { cost_usd: 0.0000002 },
    { cost_usd: 0.3333333333 },
  ];
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 3);
  assert.strictEqual(result.cost_total_usd, 0.333334);
  assert.strictEqual(result.rows_unknown_cost, 0);
});
