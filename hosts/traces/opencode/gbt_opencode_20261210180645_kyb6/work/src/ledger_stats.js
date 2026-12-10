'use strict';

/**
 * Summarize ledger rows.
 *
 * @param {Array<Object>} rows - ledger row objects
 * @returns {{rows_total: number, cost_total_usd: number, rows_unknown_cost: number}}
 */
function summarizeLedger(rows) {
  const list = Array.isArray(rows) ? rows : [];

  let costTotalUsd = 0;
  let rowsUnknownCost = 0;
  for (const row of list) {
    const cost = row && typeof row.cost_usd === 'number' && Number.isFinite(row.cost_usd)
      ? row.cost_usd
      : null;
    if (cost !== null) {
      costTotalUsd += cost;
    } else {
      // Unknown != zero: null/missing/non-numeric costs are counted, never summed as 0.
      rowsUnknownCost += 1;
    }
  }

  return {
    rows_total: list.length,
    cost_total_usd: Math.round(costTotalUsd * 1e6) / 1e6,
    rows_unknown_cost: rowsUnknownCost,
  };
}

module.exports = { summarizeLedger };
