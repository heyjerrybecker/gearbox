function summarizeLedger(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let cost_total_usd = 0;
  let rows_unknown_cost = 0;
  for (const row of list) {
    if (row && typeof row.cost_usd === 'number' && Number.isFinite(row.cost_usd)) {
      cost_total_usd += row.cost_usd;
    } else {
      rows_unknown_cost += 1;
    }
  }
  return {
    rows_total: list.length,
    cost_total_usd: Math.round(cost_total_usd * 1e6) / 1e6,
    rows_unknown_cost,
  };
}

module.exports = { summarizeLedger };
