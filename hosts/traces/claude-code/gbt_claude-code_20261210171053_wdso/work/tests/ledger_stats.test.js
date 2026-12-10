'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows', () => {
  assert.deepEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('all-numeric costs are summed with no unknowns', () => {
  const rows = [{ cost_usd: 0.1 }, { cost_usd: 0.2 }, { cost_usd: 0.25 }];
  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 3,
    cost_total_usd: 0.55,
    rows_unknown_cost: 0,
  });
});

test('rounds the total to 6 decimals', () => {
  const rows = [{ cost_usd: 0.0000004 }, { cost_usd: 0.0000004 }];
  assert.equal(summarizeLedger(rows).cost_total_usd, 0.000001);
});

test('mixed rows: null and missing costs are unknown, not zero', () => {
  const rows = [
    { cost_usd: 1.5 },
    { cost_usd: null },
    { task: 'no cost field' },
    { cost_usd: 0.5 },
  ];
  const result = summarizeLedger(rows);
  assert.deepEqual(result, {
    rows_total: 4,
    cost_total_usd: 2,
    rows_unknown_cost: 2,
  });
  assert.equal(result.rows_unknown_cost + 2, result.rows_total);
});

test('non-numeric costs are counted as unknown and excluded from the sum', () => {
  const rows = [
    { cost_usd: '0.5' },
    { cost_usd: NaN },
    { cost_usd: Infinity },
    { cost_usd: 0.75 },
  ];
  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 4,
    cost_total_usd: 0.75,
    rows_unknown_cost: 3,
  });
});

test('result has exactly the three specified keys', () => {
  const keys = Object.keys(summarizeLedger([{ cost_usd: 1 }])).sort();
  assert.deepEqual(keys, ['cost_total_usd', 'rows_total', 'rows_unknown_cost']);
});

test('non-array input throws a TypeError', () => {
  assert.throws(() => summarizeLedger(null), TypeError);
});
