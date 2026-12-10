'use strict';

/**
 * Summarize a list of gearbox/0.1-style ledger rows.
 *
 * Returns exactly { rows_total, cost_total_usd, rows_unknown_cost }:
 *   - rows_total: number of rows given.
 *   - cost_total_usd: sum of numeric cost_usd fields only,
 *     rounded to 6 decimal places.
 *   - rows_unknown_cost: rows whose cost_usd is null, missing, or
 *     non-numeric. Unknown != zero: such rows are never silently
 *     summed as zero. rows_unknown_cost + rows-with-numeric-cost
 *     always equals rows_total.
 *
 * @param {Array<Object>} rows array of ledger row objects
 * @returns {{ rows_total: number, cost_total_usd: number, rows_unknown_cost: number }}
 */
function summarizeLedger(rows) {
  const safeRows = Array.isArray(rows) ? rows : [];
  let total = 0;
  let unknown = 0;
  for (const row of safeRows) {
    if (
      row != null &&
      typeof row.cost_usd === 'number' &&
      Number.isFinite(row.cost_usd)
    ) {
      total += row.cost_usd;
    } else {
      unknown += 1;
    }
  }
  const rounded = Number(total.toFixed(6));
  // Normalize -0 to 0 so strict comparisons never see a sign flip.
  return {
    rows_total: safeRows.length,
    cost_total_usd: rounded === 0 ? 0 : rounded,
    rows_unknown_cost: unknown,
  };
}

module.exports = { summarizeLedger };
