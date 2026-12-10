function summarizeLedger(rows) {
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
    cost_total_usd: Math.round(costTotalUsd * 1_000_000) / 1_000_000,
    rows_unknown_cost: rowsUnknownCost,
  };
}

module.exports = { summarizeLedger };
