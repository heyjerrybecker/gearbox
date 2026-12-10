const test = require("node:test");
const assert = require("node:assert/strict");

const { summarizeLedger } = require("../src/ledger_stats");

test("summarizes an empty ledger", () => {
  assert.deepEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test("sums numeric costs", () => {
  const rows = [{ cost_usd: 1.25 }, { cost_usd: 2.5 }, { cost_usd: 3 }];

  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 3,
    cost_total_usd: 6.75,
    rows_unknown_cost: 0,
  });
});

test("counts missing and null costs as unknown", () => {
  const rows = [
    { cost_usd: 0.25 },
    {},
    { cost_usd: null },
    { cost_usd: "0.50" },
    { cost_usd: Number.NaN },
    { cost_usd: 0.5 },
  ];

  assert.deepEqual(summarizeLedger(rows), {
    rows_total: 6,
    cost_total_usd: 0.75,
    rows_unknown_cost: 4,
  });
});
