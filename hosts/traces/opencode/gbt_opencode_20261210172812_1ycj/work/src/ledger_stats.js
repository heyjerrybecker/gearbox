'use strict';

/**
 * Summarize an array of ledger rows.
 *
 * @param {Array<Object>} rows - Ledger row objects.
 * @returns {{rows_total: number, cost_total_usd: number, rows_unknown_cost: number}}
 *   Row count, the sum of numeric cost_usd fields (rounded to 6 decimals), and
 *   the count of rows whose cost_usd is null, missing, or non-numeric.
 */
function summarizeLedger(rows) {
  let total = 0;
  let unknown = 0;
  for (const row of rows) {
    const cost = row ? row.cost_usd : undefined;
    if (typeof cost === 'number' && Number.isFinite(cost)) {
      total += cost;
    } else {
      unknown += 1;
    }
  }
  return {
    rows_total: rows.length,
    cost_total_usd: Math.round(total * 1e6) / 1e6,
    rows_unknown_cost: unknown,
  };
}

module.exports = { summarizeLedger };
