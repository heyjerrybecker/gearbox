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

test('all numeric costs', () => {
  const rows = [{ cost_usd: 0.1 }, { cost_usd: 0.2 }, { cost_usd: 0.0000004 }];
  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 3,
    cost_total_usd: 0.3,
    rows_unknown_cost: 0,
  });
});

test('mixed rows: null, missing, and non-numeric costs are unknown, not zero', () => {
  const rows = [
    { cost_usd: 1.5 },
    { cost_usd: null },
    { task: 'x' },
    { cost_usd: '2' },
    { cost_usd: 0.25 },
  ];
  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 5,
    cost_total_usd: 1.75,
    rows_unknown_cost: 3,
  });
});
