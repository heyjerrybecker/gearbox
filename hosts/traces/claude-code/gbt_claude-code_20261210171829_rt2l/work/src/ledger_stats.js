'use strict';

/**
 * Summarize ledger rows.
 *
 * Returns exactly { rows_total, cost_total_usd, rows_unknown_cost }.
 * - rows_total: number of rows.
 * - cost_total_usd: sum of numeric cost_usd values only, rounded to 6 decimals.
 * - rows_unknown_cost: rows whose cost_usd is null, missing, or non-numeric.
 *   Unknown costs are counted here and never summed as zero.
 *
 * Invariant: rows_unknown_cost + (rows with numeric cost) === rows_total.
 */
function summarizeLedger(rows) {
  let sum = 0;
  let unknown = 0;
  for (const row of rows) {
    const cost = row ? row.cost_usd : undefined;
    if (typeof cost === 'number' && Number.isFinite(cost)) {
      sum += cost;
    } else {
      unknown += 1;
    }
  }
  return {
    rows_total: rows.length,
    cost_total_usd: Math.round(sum * 1e6) / 1e6,
    rows_unknown_cost: unknown,
  };
}

module.exports = { summarizeLedger };
