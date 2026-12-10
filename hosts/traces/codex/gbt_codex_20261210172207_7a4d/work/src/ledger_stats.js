export function summarizeLedger(rows) {
  let rows_total = 0;
  let cost_total_usd = 0;
  let rows_unknown_cost = 0;

  for (const row of rows) {
    rows_total += 1;
    if (Number.isFinite(row.cost_usd)) {
      cost_total_usd += row.cost_usd;
    } else {
      rows_unknown_cost += 1;
    }
  }

  return {
    rows_total,
    cost_total_usd: Number(cost_total_usd.toFixed(6)),
    rows_unknown_cost,
  };
}
