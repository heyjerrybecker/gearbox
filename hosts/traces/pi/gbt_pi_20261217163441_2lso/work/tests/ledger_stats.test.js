const { test } = require('node:test');
const assert = require('node:assert');
const { summarizeLedger } = require('../src/ledger_stats');

test('empty rows', () => {
  assert.deepStrictEqual(summarizeLedger([]), { rows_total: 0, cost_total_usd: 0, rows_unknown_cost: 0 });
});

test('rows with numeric costs', () => {
  const rows = [
    { cost_usd: 1.5 },
    { cost_usd: 2.25 },
    { cost_usd: 0.25 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), { rows_total: 3, cost_total_usd: 4, rows_unknown_cost: 0 });
});

test('mixed numeric and missing/null cost_usd', () => {
  const rows = [
    { cost_usd: 1.1 },
    { cost_usd: null },
    {},
    { cost_usd: '3.5' },
    { cost_usd: 2.2 },
  ];
  assert.deepStrictEqual(summarizeLedger(rows), { rows_total: 5, cost_total_usd: 3.3, rows_unknown_cost: 3 });
});
