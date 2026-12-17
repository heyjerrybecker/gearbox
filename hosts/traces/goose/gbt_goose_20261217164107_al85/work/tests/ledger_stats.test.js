'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { summarizeLedger } = require('../src/ledger_stats');

test('empty rows: returns zeros', () => {
  assert.deepEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('all-numeric costs: sums all and reports zero unknown', () => {
  const rows = [
    { cost_usd: 10.5 },
    { cost_usd: 0.25 },
    { cost_usd: 4 },
  ];
  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 3,
    cost_total_usd: 14.75,
    rows_unknown_cost: 0,
  });
});

test('mixed rows: unknown costs counted, never summed as zero', () => {
  const rows = [
    { cost_usd: 0.5 },
    { cost_usd: null },
    { cost_usd: 'n/a' },
    {},
    { cost_usd: 0.25 },
  ];
  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 5,
    cost_total_usd: 0.75,
    rows_unknown_cost: 3,
  });
});

test('non-numeric cost_usd counts as unknown (invariant holds)', () => {
  const rows = [
    { cost_usd: 1 },
    { cost_usd: 'free' },
    { cost_usd: NaN },
    { cost_usd: Infinity },
    { cost_usd: null },
    {},
  ];
  const summary = summarizeLedger(rows);
  assert.deepEqual(summary, {
    rows_total: 6,
    cost_total_usd: 1,
    rows_unknown_cost: 5,
  });
  assert.equal(summary.rows_unknown_cost + 1, summary.rows_total);
});

test('sum is rounded to 6 decimals', () => {
  const rows = [{ cost_usd: 0.1 }, { cost_usd: 0.2 }];
  assert.equal(summarizeLedger(rows).cost_total_usd, 0.3);
});
