'use strict';

// Summarize ledger rows.
// - rows_total: number of rows.
// - cost_total_usd: sum of numeric (finite) cost_usd values, rounded to 6 decimals.
// - rows_unknown_cost: rows whose cost_usd is null, missing, or non-numeric.
//   These are never summed as zero.
function summarizeLedger(rows) {
  let cost = 0;
  let unknown = 0;
  for (const row of rows) {
    const c = row && row.cost_usd;
    if (typeof c === 'number' && Number.isFinite(c)) {
      cost += c;
    } else {
      unknown += 1;
    }
  }
  return {
    rows_total: rows.length,
    cost_total_usd: Math.round(cost * 1e6) / 1e6,
    rows_unknown_cost: unknown,
  };
}

module.exports = { summarizeLedger };
