const test = require("node:test");
const assert = require("node:assert/strict");

test("summarizes empty rows", async () => {
  const { summarizeLedger } = await import("../src/ledger_stats.js");
  assert.deepEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test("summarizes rows with numeric costs", async () => {
  const { summarizeLedger } = await import("../src/ledger_stats.js");
  assert.deepEqual(
    summarizeLedger([
      { cost_usd: 1.25 },
      { cost_usd: 2.5 },
      { cost_usd: 0.0000004 },
    ]),
    { rows_total: 3, cost_total_usd: 3.75, rows_unknown_cost: 0 }
  );
});

test("counts unknown costs separately", async () => {
  const { summarizeLedger } = await import("../src/ledger_stats.js");
  const result = summarizeLedger([
    { cost_usd: 0.75 },
    {},
    { cost_usd: null },
    { cost_usd: "non-numeric" },
    { cost_usd: 0.25 },
  ]);
  assert.deepEqual(result, {
    rows_total: 5,
    cost_total_usd: 1,
    rows_unknown_cost: 3,
  });
});
