function summarizeLedger(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let total = 0;
  let unknown = 0;
  for (const row of list) {
    if (row && typeof row.cost_usd === 'number' && Number.isFinite(row.cost_usd)) {
      total += row.cost_usd;
    } else {
      unknown += 1;
    }
  }
  return {
    rows_total: list.length,
    cost_total_usd: Math.round(total * 1e6) / 1e6,
    rows_unknown_cost: unknown,
  };
}

module.exports = { summarizeLedger };
