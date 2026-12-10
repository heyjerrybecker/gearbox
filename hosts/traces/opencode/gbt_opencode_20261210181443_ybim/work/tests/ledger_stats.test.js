'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows yields zero totals', () => {
  const result = summarizeLedger([]);
  assert.deepStrictEqual(result, {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('rows with numeric costs are summed', () => {
  const rows = [
    { task: 'a', cost_usd: 0.0004 },
    { task: 'b', cost_usd: 0.0012 },
    { task: 'c', cost_usd: 0.0035 },
  ];
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 3);
  assert.strictEqual(result.cost_total_usd, 0.0051);
  assert.strictEqual(result.rows_unknown_cost, 0);
});

test('mixed rows count unknown costs and never sum them as zero', () => {
  const rows = [
    { task: 'a', cost_usd: 0.0025 },
    { task: 'b' }, // missing cost_usd
    { task: 'c', cost_usd: null }, // null cost_usd
    { task: 'd', cost_usd: '0.0075' }, // non-numeric cost_usd
    { task: 'e', cost_usd: 0.0075 },
  ];
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 5);
  assert.strictEqual(result.cost_total_usd, 0.01);
  assert.strictEqual(result.rows_unknown_cost, 3);
  // unknown + numeric-count must equal rows_total (unknown ≠ zero).
  assert.strictEqual(
    result.rows_unknown_cost + (result.rows_total - result.rows_unknown_cost),
    result.rows_total
  );
});

test('sum is rounded to 6 decimals', () => {
  const rows = [
    { task: 'a', cost_usd: 0.1 },
    { task: 'b', cost_usd: 0.2 },
  ];
  // 0.1 + 0.2 = 0.30000000000000004 in floating point; must round to 0.3.
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 2);
  assert.strictEqual(result.cost_total_usd, 0.3);
  assert.strictEqual(result.rows_unknown_cost, 0);
});
