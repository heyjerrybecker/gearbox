function summarizeLedger(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let cost_total_usd = 0;
  let rows_unknown_cost = 0;
  for (const row of list) {
    const v = row && row.cost_usd;
    if (typeof v === 'number' && Number.isFinite(v)) {
      cost_total_usd += v;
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
