'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows -> zero totals, exact result shape', () => {
  assert.deepStrictEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test('rows with numeric costs are summed and rounded to 6 decimals', () => {
  const rows = [
    { task: 'a', cost_usd: 0.1 },
    { task: 'b', cost_usd: 0.2 },
    { task: 'c', cost_usd: 1.5 },
    { task: 'd', cost_usd: 2.25 },
  ];
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 4);
  // float sum is 4.050000000000000x; 6-decimal rounding yields exactly 4.05
  assert.strictEqual(result.cost_total_usd, 4.05);
  assert.strictEqual(result.rows_unknown_cost, 0);
});

test('mixed rows: unknown costs are counted, never summed as zero', () => {
  const rows = [
    { task: 'numeric', cost_usd: 1.25 },
    { task: 'null', cost_usd: null },
    { task: 'undefined', cost_usd: undefined },
    { task: 'missing entirely' },
    { task: 'string', cost_usd: '2.50' },
    { task: 'nan', cost_usd: NaN },
    { task: 'numeric again', cost_usd: 3.75 },
  ];
  const result = summarizeLedger(rows);
  assert.strictEqual(result.rows_total, 7);
  assert.strictEqual(result.cost_total_usd, 5);
  // null, undefined, missing, string, NaN -> 5 unknown rows
  assert.strictEqual(result.rows_unknown_cost, 5);
  // invariant: unknown + numeric = total
  assert.strictEqual(result.rows_unknown_cost + 2, result.rows_total);
});

test('gate-style mixed fixture: exact three-key shape with unknown=3', () => {
  const rows = [
    { task: 'a', cost_usd: 0.25 },
    { task: 'b', cost_usd: 0.50 },
    { task: 'null cost', cost_usd: null },
    { task: 'missing cost' },
    { task: 'string cost', cost_usd: 'oops' },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 5,
    cost_total_usd: 0.75,
    rows_unknown_cost: 3,
  });
});
