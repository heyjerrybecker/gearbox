'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows', () => {
  assert.deepStrictEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('all-numeric costs', () => {
  const rows = [{ cost_usd: 0.1 }, { cost_usd: 0.2 }, { cost_usd: 0.0000004 }];
  const result = summarizeLedger(rows);
  assert.deepStrictEqual(result, {
    rows_total: 3,
    cost_total_usd: 0.3,
    rows_unknown_cost: 0,
  });
  const numericCount = rows.filter((r) => typeof r.cost_usd === 'number').length;
  assert.strictEqual(result.rows_unknown_cost + numericCount, result.rows_total);
});

test('mixed rows with null, missing, and non-numeric cost_usd', () => {
  const rows = [
    { cost_usd: 1.5 },
    { cost_usd: null },
    {},
    { cost_usd: '2' },
    { cost_usd: 0.25 },
  ];
  const result = summarizeLedger(rows);
  assert.deepStrictEqual(result, {
    rows_total: 5,
    cost_total_usd: 1.75,
    rows_unknown_cost: 3,
  });
  // Invariant: unknown-cost rows + numeric-cost rows = rows_total.
  const numericCount = rows.filter((r) => typeof r.cost_usd === 'number').length;
  assert.strictEqual(result.rows_unknown_cost + numericCount, result.rows_total);
});

test('null-cost and missing-cost rows are never summed as zero', () => {
  const rows = [{ cost_usd: null }, {}];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 2,
    cost_total_usd: 0,
    rows_unknown_cost: 2,
  });
});
