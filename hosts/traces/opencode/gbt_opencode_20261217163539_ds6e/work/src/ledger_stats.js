'use strict';

/**
 * Summarize an array of ledger rows.
 *
 * Returns exactly `{ rows_total, cost_total_usd, rows_unknown_cost }`:
 *   - rows_total: number of rows given.
 *   - cost_total_usd: sum of numeric `cost_usd` fields only,
 *     rounded to 6 decimals.
 *   - rows_unknown_cost: rows whose `cost_usd` is null, missing, or
 *     non-numeric. Unknown is never silently summed as zero:
 *     rows_unknown_cost + rows-with-numeric-cost = rows_total.
 *
 * @param {Array<Object>} rows ledger row objects
 * @returns {{rows_total: number, cost_total_usd: number, rows_unknown_cost: number}}
 */
function summarizeLedger(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let sum = 0;
  let unknown = 0;
  for (const row of list) {
    if (row && typeof row.cost_usd === 'number' && Number.isFinite(row.cost_usd)) {
      sum += row.cost_usd;
    } else {
      unknown += 1;
    }
  }
  return {
    rows_total: list.length,
    cost_total_usd: Math.round(sum * 1e6) / 1e6,
    rows_unknown_cost: unknown,
  };
}

module.exports = { summarizeLedger };
