'use strict';

/**
 * Summarize ledger rows by count and cost.
 *
 * A row's cost counts as known only when `cost_usd` is a finite number.
 * Null, missing, or non-numeric costs are never summed as zero; they are
 * counted in `rows_unknown_cost` instead.
 *
 * @param {Array<object>} rows ledger row objects
 * @returns {{ rows_total: number, cost_total_usd: number, rows_unknown_cost: number }}
 */
function summarizeLedger(rows) {
  if (!Array.isArray(rows)) {
    throw new TypeError('summarizeLedger: rows must be an array');
  }

  let rowsTotal = 0;
  let rowsUnknownCost = 0;
  let costSum = 0;

  for (const row of rows) {
    rowsTotal += 1;
    const cost = row !== null && typeof row === 'object' ? row.cost_usd : undefined;
    if (typeof cost === 'number' && Number.isFinite(cost)) {
      costSum += cost;
    } else {
      rowsUnknownCost += 1;
    }
  }

  return {
    rows_total: rowsTotal,
    cost_total_usd: Math.round(costSum * 1e6) / 1e6,
    rows_unknown_cost: rowsUnknownCost,
  };
}

module.exports = { summarizeLedger };
