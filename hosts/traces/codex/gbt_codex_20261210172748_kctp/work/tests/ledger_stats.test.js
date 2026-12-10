import assert from "node:assert/strict";
import test from "node:test";
import { summarizeLedger } from "../src/ledger_stats.js";

test("returns zero totals for empty rows", () => {
  assert.deepEqual(summarizeLedger([]), {
    rows_total: 0,
    cost_total_usd: 0,
    rows_unknown_cost: 0,
  });
});

test("sums numeric costs", () => {
  assert.deepEqual(
    summarizeLedger([
      { cost_usd: 1.25 },
      { cost_usd: 2.5 },
      { cost_usd: 0.25 },
    ]),
    { rows_total: 3, cost_total_usd: 4, rows_unknown_cost: 0 },
  );
});

test("sums numeric costs while counting all rows", () => {
  assert.deepEqual(
    summarizeLedger([
      { cost_usd: 1.1 },
      {},
      { cost_usd: null },
      { cost_usd: 2.2 },
    ]),
    { rows_total: 4, cost_total_usd: 3.3, rows_unknown_cost: 2 },
  );
});

test("counts non-numeric costs as unknown without summing them", () => {
  assert.deepEqual(
    summarizeLedger([
      { cost_usd: 0.5 },
      { cost_usd: "0.25" },
      {},
      { cost_usd: null },
      { cost_usd: NaN },
      { cost_usd: 0.25 },
    ]),
    { rows_total: 6, cost_total_usd: 0.75, rows_unknown_cost: 4 },
  );
});
