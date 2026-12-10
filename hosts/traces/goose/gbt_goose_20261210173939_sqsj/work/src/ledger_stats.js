'use strict';

/**
 * Summarize an array of ledger row objects.
 *
 * rows_total counts every row. Only rows whose cost_usd is a numeric
 * (finite number) value contribute to cost_total_usd. Rows whose cost_usd
 * is null, missing, or non-numeric are counted in rows_unknown_cost —
 * they are never silently treated as zero, so the identity
 * rows_unknown_cost + (rows with numeric cost) = rows_total always holds.
 *
 * @param {Array<Object>} rows
 * @returns {{ rows_total: number, cost_total_usd: number, rows_unknown_cost: number }}
 */
function summarizeLedger(rows) {
  let costTotal = 0;
  let rowsUnknownCost = 0;
  for (const row of rows) {
    const cost = row && row.cost_usd;
    if (typeof cost === 'number' && Number.isFinite(cost)) {
      costTotal += cost;
    } else {
      rowsUnknownCost += 1;
    }
  }
  return {
    rows_total: rows.length,
    cost_total_usd: Math.round(costTotal * 1e6) / 1e6,
    rows_unknown_cost: rowsUnknownCost,
  };
}

module.exports = { summarizeLedger };
