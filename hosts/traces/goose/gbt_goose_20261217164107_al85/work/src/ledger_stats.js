'use strict';

/**
 * Summarize an array of ledger rows.
 *
 * Returns exactly { rows_total, cost_total_usd, rows_unknown_cost }:
 * - rows_total: number of rows in the input array.
 * - cost_total_usd: sum of numeric cost_usd fields only,
 *   rounded to 6 decimals.
 * - rows_unknown_cost: rows whose cost_usd is null, missing, or
 *   non-numeric. Unknown costs are never silently summed as zero:
 *   rows_unknown_cost + rows-with-numeric-cost = rows_total.
 *
 * @param {Array<Object>} rows - ledger row objects.
 * @returns {{rows_total: number, cost_total_usd: number, rows_unknown_cost: number}}
 */
function summarizeLedger(rows) {
  const list = Array.isArray(rows) ? rows : [];

  let total = 0;
  let unknown = 0;
  for (const row of list) {
    const cost = row ? row.cost_usd : undefined;
    if (typeof cost === 'number' && Number.isFinite(cost)) {
      total += cost;
    } else {
      // Unknown != zero: count it rather than silently summing it as 0.
      unknown += 1;
    }
  }

  return {
    rows_total: list.length,
    cost_total_usd: Number(total.toFixed(6)),
    rows_unknown_cost: unknown,
  };
}

module.exports = { summarizeLedger };
