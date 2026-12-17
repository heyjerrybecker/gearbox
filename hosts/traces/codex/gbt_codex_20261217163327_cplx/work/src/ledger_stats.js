function summarizeLedger(rows) {
  let rows_unknown_cost = 0;
  const cost_total_usd = rows.reduce((total, row) => {
    const cost = row.cost_usd;
    if (typeof cost === "number" && Number.isFinite(cost)) {
      return total + cost;
    }

    rows_unknown_cost += 1;
    return total;
  }, 0);

  return {
    rows_total: rows.length,
    cost_total_usd: Number(cost_total_usd.toFixed(6)),
    rows_unknown_cost,
  };
}

module.exports = { summarizeLedger };
