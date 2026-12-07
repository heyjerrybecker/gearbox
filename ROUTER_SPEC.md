# Gearbox Router Spec v1 — Cost-Efficient Defaults + Harness-Level Escalation

**Budget:** $300/mo default via `install.sh` (80% $240, 90% $270, 95% $285) — `--budget 450` override (80/90/95% at $360/$405/$427.5); live value in `workforce-budget/baseline.json`, EnMaaS dashboard long-lived key

**Catalog:**
- `Muse Spark Open rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4` via enmaas-chat — Scotty Orchestrator (multimodal) pinned
- `GLM-5-3 rits/zai-org/glm-5-3` via enmaas-chat — C-Suite planners (deep reasoning)
- `DeepSeek-V4.1-Flash rits/deepseek-ai/DeepSeek-V4.1-Flash-1017` via enmaas-chat — high-volume subs
- `gpt-6-luna` via enmaas-responses — cheapest trivial
- Escalation: `gpt-6.1-sol` via enmaas-responses, `claude-opus-5-5/sonnet-4.6` via anthropic (frontier)

**Model×LoE matrix (source d50aecea $0.0017 bench):**
- `pm_triage` → DeepSeek:low (0.78 conf, 1.5s, $0.0001) — GLM:low if nuance
- `ops_summary/sec_check` → GLM-5-3:low (0.81-0.85 conf, 3s, $0.0003)

**Rule:** Every `Scotty→C-Suite→sub` delegation: harness checks task class + complexity (1-5) + headroom vs matrix; defaults to GLM:low/Flash:low, escalates to Sol/Opus:med only if complexity≥4 AND headroom>10% AND Harness² probe shows ≥ parity at ≤50% cost. Logs model, provider, LoE, reason, cost to MLflow hermes-budget-trends. Unknown ≠ zero.

*Locked 2026-12-01 — single source for all fan-out*

**LFM2 Addendum (2026-12-01 bench 75a3a4ee):** `LFM2-1.2B` proven as *narrow PM triage delegate* under Kirk (`rank 5/0.95` win) — not yet router. Run on `DeepSeek:low` fallback for `model+LoE` and `GLM:low` for `P(relevant)` until calibrated. Logged $0 local cost.

**Compass MCP addendum (2026-12-07):** `live-skills.json` is built **live** from the Compass MCP server — `https://compass.redhat.com/api/mcp-actions/v1/core`, Streamable HTTP, Bearer API key (keychain `compass-api-key/jerry`; verified server v0.2.2, 52 tools). Queries: `query-catalog-entities {kind: AiResource}` → the skills catalog (93 skills, `spec.type=skill`, each with a SKILL.md source URL) + `search-ess-requirements` → compliance supplement. Pasted-doc drift: `search` → `compass-knowledge-base`, `list-soundcheck-info` → `search-ess-requirements` (both removed server-side). Routing rule: new task class `compass_lookup` → `GLM-5-3:low`; **any route that drives live Compass MCP calls** (`options.compassCalls: true` or the class) is **floored at `GLM-5-3:low` — never DeepSeek/Luna** — because interactive tool-use over the live catalog needs the reliability tier. Escalation above the floor is unchanged (complexity≥4 AND headroom>10%). 0600 guard, degraded→static-fallback, and never-log-Bearer semantics unchanged. Refresh: `python3 scripts/compass_skills_snapshot.py`.
