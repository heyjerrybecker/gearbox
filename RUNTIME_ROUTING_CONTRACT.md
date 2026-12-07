# Gearbox Runtime Routing Contract — v1

**Trigger:** Every `Scotty → C-Suite → sub-agent` delegation.

**Harness checks before spawn:**
1. Task class (PM triage / ops_bullet / sec_check + complexity score 1-5)
2. Headroom: `remaining = total_monthly_limit_usd - mtd_spend` from `baseline.json` ($300 default; `--budget N` at install) + `quota.limit_usd` (EnMaaS)
3. Matrix: `modes.json model_loe_matrix` — winner `DeepSeek:low` for triage, `GLM:low` for ops/sec

**Decision:**
- Default: `GLM-5-3:low` (planners) / `DeepSeek:low` / `Luna:low` (subs) via `enmaas-chat`
- Escalate to `6.1 Sol / gpt-6-luna:med` or `Opus 5.5 / Sonnet 4.6 via anthropic` only if complexity ≥4 AND headroom > 10% AND prior Harness² probe shows ≥ parity at ≤50% cost
- Never auto-bump cap; never log Bearer; Scotty pinned `Muse-Spark-Open` never swapped

**Log:** Every spawn → `hermes-budget-trends` metrics `cost_usd, latency_ms, quality, budget_pct` + params `model, provider, LoE, reason`. Unknown ≠ zero.

**Revert:** All budget swaps revert 2026-12-01 per baseline; future batch via #2 offer → Jerry approve.
