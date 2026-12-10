'use strict';

/**
 * Summarize ledger rows.
 *
 * Unknown is not zero: a row whose cost_usd is null, missing, or non-numeric
 * (including NaN/Infinity) is counted in rows_unknown_cost and never summed.
 *
 * @param {Array<object>} rows
 * @returns {{ rows_total: number, cost_total_usd: number, rows_unknown_cost: number }}
 */
function summarizeLedger(rows) {
  let rowsTotal = 0;
  let rowsUnknownCost = 0;
  let costSum = 0;
  for (const row of rows) {
    rowsTotal += 1;
    const cost = row ? row.cost_usd : undefined;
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
