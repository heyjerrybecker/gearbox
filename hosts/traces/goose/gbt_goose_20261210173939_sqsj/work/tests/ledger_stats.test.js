'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { summarizeLedger } = require('../src/ledger_stats.js');

test('empty rows: zero rows, zero cost, zero unknown', () => {
  const result = summarizeLedger([]);
  assert.deepStrictEqual(result, { rows_total: 0, cost_total_usd: 0, rows_unknown_cost: 0 });
  // Returns exactly the three summary keys.
  assert.deepStrictEqual(
    Object.keys(result).sort(),
    ['cost_total_usd', 'rows_total', 'rows_unknown_cost'],
  );
});

test('all-numeric costs are summed and rounded to 6 decimals', () => {
  // Classic float artifact: 0.1 + 0.2 must come back as 0.3, not 0.30000000000000004.
  assert.deepStrictEqual(
    summarizeLedger([{ cost_usd: 0.1 }, { cost_usd: 0.2 }]),
    { rows_total: 2, cost_total_usd: 0.3, rows_unknown_cost: 0 },
  );

  // Longer sum, including a zero-cost row that still counts toward rows_total only.
  assert.deepStrictEqual(
    summarizeLedger([
      { ledger_id: 'a1', cost_usd: 1.25 },
      { ledger_id: 'a2', cost_usd: 0.123456789 },
      { ledger_id: 'a3', cost_usd: 0 },
    ]),
    { rows_total: 3, cost_total_usd: 1.373457, rows_unknown_cost: 0 },
  );
});

test('mixed rows: null and missing costs count as unknown, never as zero', () => {
  const rows = [
    { ledger_id: 'b1', cost_usd: 3.5 },  // counted in the sum
    {},                                  // missing cost_usd -> unknown
    { ledger_id: 'b2', cost_usd: null }, // null cost_usd -> unknown
    { note: 'no cost column' },          // missing cost_usd -> unknown
    { ledger_id: 'b3', cost_usd: 1 },    // counted in the sum
  ];
  const result = summarizeLedger(rows);
  assert.deepStrictEqual(result, { rows_total: 5, cost_total_usd: 4.5, rows_unknown_cost: 3 });
  // Invariant: unknown + numeric rows = total.
  assert.strictEqual(result.rows_unknown_cost + 2, result.rows_total);
});

test('non-numeric cost values are unknown, and unknown rows add nothing to the sum', () => {
  const rows = [
    { ledger_id: 'c1', cost_usd: '0.75' },  // numeric string -> unknown, not summed
    { ledger_id: 'c2', cost_usd: null },    // null -> unknown
    { ledger_id: 'c3' },                    // missing -> unknown
    { ledger_id: 'c4', cost_usd: 0.75 },    // numeric
    { ledger_id: 'c5', cost_usd: 0 },       // numeric (zero is known, not unknown)
  ];
  assert.deepStrictEqual(
    summarizeLedger(rows),
    { rows_total: 5, cost_total_usd: 0.75, rows_unknown_cost: 3 },
  );
});
