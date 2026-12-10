'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { summarizeLedger } = require('../src/ledger_stats');

test('empty rows: zero count and zero cost', () => {
  assert.deepStrictEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('sums rows with numeric cost_usd', () => {
  const rows = [
    { cost_usd: 1.25 },
    { cost_usd: 2.5 },
    { cost_usd: 0.125 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 3,
    cost_total_usd: 3.875,
    rows_unknown_cost: 0,
  });
});

test('rounds the total to 6 decimals', () => {
  const rows = [{ cost_usd: 0.1 }, { cost_usd: 0.2 }];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 2,
    cost_total_usd: 0.3,
    rows_unknown_cost: 0,
  });
});

test('mixing numeric, missing, and null cost_usd', () => {
  const rows = [
    { cost_usd: 1.5 },
    {},
    { cost_usd: null },
    { cost_usd: 0.25 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 4,
    cost_total_usd: 1.75,
    rows_unknown_cost: 2,
  });
});

test('unknown is not zero: non-numeric costs are counted, never summed', () => {
  const rows = [
    { cost_usd: 0.5 },
    { cost_usd: '1.75' },
    {},
    { cost_usd: null },
    { cost_usd: 0.25 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 5,
    cost_total_usd: 0.75,
    rows_unknown_cost: 3,
  });
});
