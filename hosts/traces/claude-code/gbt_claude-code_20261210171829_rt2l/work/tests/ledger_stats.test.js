'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows returns zero totals and zero unknown', () => {
  assert.deepStrictEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('all-numeric costs are summed, rounded to 6 decimals, with zero unknown', () => {
  const rows = [{ cost_usd: 0.1 }, { cost_usd: 0.2 }, { cost_usd: 0.0000004 }];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 3,
    cost_total_usd: 0.3,
    rows_unknown_cost: 0,
  });
});

test('null-cost and missing-cost rows are counted as unknown, not zero', () => {
  const rows = [
    { cost_usd: 1.5 },
    { cost_usd: null },
    { task: 'no cost field' },
    { cost_usd: 0.25 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 4,
    cost_total_usd: 1.75,
    rows_unknown_cost: 2,
  });
});

test('non-numeric cost rows are counted as unknown and excluded from the sum', () => {
  const rows = [
    { cost_usd: 1.5 },
    { cost_usd: null },
    { task: 'no cost field' },
    { cost_usd: '2.0' },
    { cost_usd: 0.25 },
  ];
  const result = summarizeLedger(rows);
  assert.deepStrictEqual(result, {
    rows_total: 5,
    cost_total_usd: 1.75,
    rows_unknown_cost: 3,
  });
  assert.strictEqual(result.rows_unknown_cost + 2, result.rows_total);
});

test('result has exactly the three documented keys', () => {
  assert.deepStrictEqual(
    Object.keys(summarizeLedger([{ cost_usd: 1 }, {}])).sort(),
    ['cost_total_usd', 'rows_total', 'rows_unknown_cost'],
  );
});
