# Gearbox Metrics Dashboard Spec

Compare baseline vs Gearbox on cost per task, latency p50, and headroom to $450 cap ($360/$405/$427.5). Source: MLflow `hermes-budget-trends` — bench `d50aecea $0.0017/12 runs` as baseline, `router.js` live routing as Gearbox.

Dashboard pulls `cost_usd`, `latency_ms`, `budget_pct` per delegation via `harness_spec.json` dual-meter (EnMaaS + AIR).
