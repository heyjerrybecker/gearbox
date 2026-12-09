# Gearbox Runtime Routing Contract — v1.1

**Trigger:** Every `Scotty → C-Suite → sub-agent` delegation.

**Harness checks before spawn:**
1. Task class (PM triage / ops_bullet / sec_check + complexity score 1-5)
2. Headroom: `remaining = total_monthly_limit_usd - mtd_spend` from `baseline.json` ($300 default; `--budget N` at install) + `quota.limit_usd` (EnMaaS)
3. Matrix: `modes.json model_loe_matrix` — winner `GLM:low` for triage/ops/sec (2026-12-09 verification: 10/10 suite)

**Decision:**
- Default: `GLM-5-3:low` (planners, triage, subs) / `Luna:low` (trivial subs) via `enmaas-chat` / `enmaas-responses`
- Escalate to `6.1 Sol / gpt-6-luna:med` or `Opus 5.5 / Sonnet 4.6 via anthropic` only if complexity ≥4 AND headroom > 10% AND prior Harness² probe shows ≥ parity at ≤50% cost
- Never auto-bump cap; never log Bearer; Scotty pinned `Muse-Spark-Open` never swapped
- DeepSeek-V4.1-Flash removed 2026-12-09 ahead of the EnMaaS sunset — no route, matrix cell, or fallback may target it; a stale `DeepSeek:*` winner degrades to the static GLM picks (see ROUTER_SPEC.md sunset addendum)

**Log:** Every spawn → `hermes-budget-trends` metrics `cost_usd, latency_ms, quality, budget_pct` + params `model, provider, LoE, reason`. Unknown ≠ zero.

**Revert:** All budget swaps revert 2026-12-01 per baseline; future batch via Router Agent offer → Jerry approve.
