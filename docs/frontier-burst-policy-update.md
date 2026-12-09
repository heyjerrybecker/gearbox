# Frontier Burst — Per-Task Auto-Revert Policy (Jerry-approved 2026-12-03)

**Change:** Router Agent may burst any delegated task to a frontier model/LoE when `src/router.js` deems it cheapest-that-passes. No per-burst human tap required.

**How it works:**
- Home base stays low-cost (`~/.hermes/profiles/*/config.yaml` default untouched).
- Per task: `src/delegation_hook.js` → `src/router.js` (live-catalog.json 40 models + live-skills.json 12 + model_loe_matrix) picks `{model, provider, loe, skills, reason}`.
- Child spawns on that model, logs `cost/latency/skills_used` to `~/.hermes/workforce-budget/ledger.jsonl`, dies — next task auto-reverts to home base.

**Safeguards kept:**
- $1.00 overnight eval cap + $2.00 finish-line cap (park & report, don't burn).
- Budget measured via list-price estimate (~$0.68/$1.00 + $0.42/$2.00 to date), Scotty pinned to Muse Spark Open.
- M3.3 verified: 8/10 at 0.25× cost (routed $0.045 vs baseline $0.179) — frontier only when it beats cheap.

**New route:** `frontier_worker` → `claude-sonnet-5-5` via `enmaas-anthropic`, `reasoning_effort: medium`, $2/$10 list (added to `~/.hermes/profiles/data/config.yaml` delegation.backends.model_map).

**Kirk:** Reverted `picard` from Sonnet medium → `rits/zai-org/glm-5-3` low via `enmaas-chat` as cheap home base. Muse Spark Open remains Scotty's pinned C-suite tier; GLM low is correct cheap default for PM triage.

**For Gearbox commit:** Update `docs/PLAN-finish-line.md`, `workforce-budget/modes.json`, and `src/router.js` comments to reflect frontier burst auto-revert + ledger safeguards. No secrets.
