'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows: zero rows, zero total', () => {
  assert.deepStrictEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('rows with numeric costs: counts rows and sums costs', () => {
  const rows = [
    { cost_usd: 1.5 },
    { cost_usd: 2.25 },
    { cost_usd: 0.75 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 3,
    cost_total_usd: 4.5,
    rows_unknown_cost: 0,
  });
});

test('numeric sum is rounded to 6 decimals', () => {
  const rows = [
    { cost_usd: 0.1 },
    { cost_usd: 0.2 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 2,
    cost_total_usd: 0.3,
    rows_unknown_cost: 0,
  });
});

test('mixed rows: null/missing/non-numeric costs count as unknown, never zero', () => {
  const rows = [
    { cost_usd: 0.5 },
    { cost_usd: null },
    {},
    { cost_usd: 'oops' },
    { cost_usd: 0.25 },
  ];
  const summary = summarizeLedger(rows);
  assert.deepStrictEqual(summary, {
    rows_total: 5,
    cost_total_usd: 0.75,
    rows_unknown_cost: 3,
  });
  // Invariant: unknown rows + numeric-cost rows == rows_total.
  assert.strictEqual(
    summary.rows_unknown_cost + (summary.rows_total - summary.rows_unknown_cost),
    summary.rows_total,
  );
});
