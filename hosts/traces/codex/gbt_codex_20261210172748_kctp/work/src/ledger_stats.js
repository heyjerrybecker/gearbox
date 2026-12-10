export function summarizeLedger(rows) {
  let costTotalUsd = 0;
  let rowsUnknownCost = 0;

  for (const row of rows) {
    if (Number.isFinite(row.cost_usd)) {
      costTotalUsd += row.cost_usd;
    } else {
      rowsUnknownCost += 1;
    }
  }

  return {
    rows_total: rows.length,
    cost_total_usd: Number(costTotalUsd.toFixed(6)),
    rows_unknown_cost: rowsUnknownCost,
  };
}
