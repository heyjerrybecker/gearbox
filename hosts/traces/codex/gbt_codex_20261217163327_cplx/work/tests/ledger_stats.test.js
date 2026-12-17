const test = require("node:test");
const assert = require("node:assert");

const { summarizeLedger } = require("../src/ledger_stats");

test("summarizes empty rows", () => {
  assert.deepStrictEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test("summarizes rows with numeric costs", () => {
  const rows = [{ cost_usd: 1.25 }, { cost_usd: 2.5 }];

  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 2,
    cost_total_usd: 3.75,
    rows_unknown_cost: 0,
  });
});

test("summarizes mixed numeric, missing, and null costs", () => {
  const rows = [
    { cost_usd: 1.1 },
    {},
    { cost_usd: null },
    { cost_usd: 2.2 },
    { cost_usd: "not-a-number" },
  ];

  assert.deepStrictEqual(summarizeLedger(rows), {
    rows_total: 5,
    cost_total_usd: 3.3,
    rows_unknown_cost: 3,
  });
});
