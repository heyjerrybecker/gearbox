'use strict';

/**
 * Summarize ledger rows.
 *
 * @param {Array<Object>} rows - Array of ledger row objects.
 * @returns {{rows_total: number, cost_total_usd: number, rows_unknown_cost: number}}
 *   rows_total: number of rows.
 *   cost_total_usd: sum of numeric cost_usd fields only, rounded to 6 decimals.
 *   rows_unknown_cost: rows whose cost_usd is null, missing, or non-numeric;
 *   never silently summed as zero.
 *   rows_unknown_cost + rows with a numeric cost_usd always equals rows_total.
 */
function summarizeLedger(rows) {
  const rowsArray = Array.isArray(rows) ? rows : [];

  let costTotalUsd = 0;
  let rowsUnknownCost = 0;
  for (const row of rowsArray) {
    if (
      row &&
      typeof row.cost_usd === 'number' &&
      Number.isFinite(row.cost_usd)
    ) {
      costTotalUsd += row.cost_usd;
    } else {
      rowsUnknownCost += 1;
    }
  }

  return {
    rows_total: rowsArray.length,
    cost_total_usd: Math.round(costTotalUsd * 1e6) / 1e6,
    rows_unknown_cost: rowsUnknownCost,
  };
}

module.exports = { summarizeLedger };
