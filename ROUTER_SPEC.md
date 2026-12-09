# Gearbox Router Spec v1.1 — Cost-Efficient Defaults + Harness-Level Escalation

**Budget:** $300/mo default via `install.sh` (80% $240, 90% $270, 95% $285) — `--budget 450` override (80/90/95% at $360/$405/$427.5); live value in `workforce-budget/baseline.json`, EnMaaS dashboard long-lived key

**Catalog:**
- `Muse Spark Open rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4` via enmaas-chat — Scotty Orchestrator (multimodal) pinned
- `GLM-5-3 rits/zai-org/glm-5-3` via enmaas-chat — C-Suite planners + high-volume subs (triage/ops/sec)
- `gpt-6-luna` via enmaas-responses — cheapest trivial
- Escalation: `gpt-6.1-sol` via enmaas-responses, `claude-opus-5-5/sonnet-4.6` via anthropic (frontier)

**Model×LoE matrix (d50aecea $0.0017 bench + 2026-12-09 GLM verification):**
- `pm_triage` → GLM-5-3:low (10/10 suite 2026-12-09; $0.0004, 3s)
- `ops_summary/sec_check` → GLM-5-3:low (0.81-0.85 conf, 3s, $0.0003)

**Rule:** Every `Scotty→C-Suite→sub` delegation: harness checks task class + complexity (1-5) + headroom vs matrix; defaults to GLM:low / Luna:low, escalates to Sol/Opus:med only if complexity≥4 AND headroom>10% AND Harness² probe shows ≥ parity at ≤50% cost. Logs model, provider, LoE, reason, cost to MLflow hermes-budget-trends. Unknown ≠ zero.

*Locked 2026-12-01 — single source for all fan-out · v1.1 2026-12-09 (DeepSeek sunset)*

**DeepSeek sunset addendum (2026-12-09):** `DeepSeek-V4.1-Flash rits/deepseek-ai/DeepSeek-V4.1-Flash-1017` removed from this catalog, the Harness² bench matrix, every fallback path (router static matrix, bot factory high-volume route, workforce budget-mode routes, per-profile configs incl. Iris's `cheap_worker`), and the router family map — ahead of the announced EnMaaS sunset. **Sunset date: not yet published by EnMaaS as of 2026-12-09** (no deprecation metadata on `/v1/models`; dashboard is SSO-walled; external providers retire the non-1017 Flash variants Dec 15–23, 2026 — Baseten/Azure, signal only). When the date is announced it is recorded here and in `workforce-budget/sunset-log.jsonl`; `scripts/catalog_refresh.py` appends the wire-drop date automatically on the first refresh where the model is absent from both wires. Replacement verified per Jerry's lean (GLM): M3.3 pm_triage fixtures t1/t6/t9 re-run 2026-12-09 with GLM-5-3:low — suite 10/10 (was 8/10; t6 3→9, t9 9→10), quality 29/30 vs DeepSeek 22/30, latency 2–4× lower, measured cost delta +$0.0006/task. A stale `DeepSeek:*` matrix winner no longer resolves to a model id and falls back to the static GLM picks.

**LFM2 Addendum (2026-12-01 bench 75a3a4ee):** `LFM2-1.2B` proven as *narrow PM triage delegate* under Kirk (`rank 5/0.95` win) — not yet router. Run on `GLM:low` for both `model+LoE` and `P(relevant)` until calibrated (DeepSeek fallback removed at sunset). Logged $0 local cost.

**Compass MCP addendum (2026-12-07):** `live-skills.json` is built **live** from the Compass MCP server — `https://compass.redhat.com/api/mcp-actions/v1/core`, Streamable HTTP, Bearer API key (keychain `compass-api-key/jerry`; verified server v0.2.2, 52 tools). Queries: `query-catalog-entities {kind: AiResource}` → the skills catalog (93 skills, `spec.type=skill`, each with a SKILL.md source URL) + `search-ess-requirements` → compliance supplement. Pasted-doc drift: `search` → `compass-knowledge-base`, `list-soundcheck-info` → `search-ess-requirements` (both removed server-side). Routing rule: new task class `compass_lookup` → `GLM-5-3:low`; **any route that drives live Compass MCP calls** (`options.compassCalls: true` or the class) is **floored at `GLM-5-3:low` — never the cheap seats (Luna)** — because interactive tool-use over the live catalog needs the reliability tier. Escalation above the floor is unchanged (complexity≥4 AND headroom>10%). 0600 guard, degraded→static-fallback, and never-log-Bearer semantics unchanged. Refresh: `python3 scripts/compass_skills_snapshot.py`.

**Complex-gate retirement (2026-12-09):** the former pm_triage complex gate (complexity≥4 → force GLM) is retired — pm_triage now defaults to GLM:low, which is what the gate existed to reach around DeepSeek. Standard escalation (complexity≥4 AND headroom>10%) still applies on top.

**Magic Onboarding addendum (2026-12-09):** two Router-owned artifacts are now built automatically at install time (`src/onboarding.js`) and live in the budget dir as fresh routing state:
- **`router-reference-table.json`** — model availability (live EnMaaS catalog when reachable, else published-only) × the `workforce-budget/benchmarks.md` industry figures × per-task-class winners from the `model_loe_matrix`, each row carrying model/provider/LoE/price hint/skill package/evidence/pricing caveats. `src/router.js` treats it as the **middle tier of truth: live catalog → reference table → static matrix**; sunset rows (`availability: sunset`) never route. No secrets — policy data, readable like modes.json.
- **`skills-activation-map.json`** — the task class → skills distillation of the Associate's personal skills library (live Compass snapshot when trusted, else the local harness skills walk). When `live-skills.json` is unusable, the router's `skills_used` falls back to this map, so a fresh install routes skills out of the box.
- **Fleet:** the fleet manifest (9 agents, Orchestrator→Bot Spawner→rest chain, created/reused per agent) lands in `fleet-manifest.json` in the same dir; agent souls (Direction + Workflow Protocol + Learning Loop) render from `templates/*.SOUL.md.template` with the Associate's chosen Orchestrator name.
- Budget behavior unchanged: the Compass MCP floor (GLM-5-3:low, never the cheap seats) and escalation rules apply identically on top of any tier. Off-Hermes, `gearbox.route` remains advisory per kirk-v2 §4.
