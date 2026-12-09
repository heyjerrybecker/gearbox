# Gearbox — Finish-Line Plan (M1–M3)

**Owner of execution:** Router Agent (`data`) — plans, assigns model+LoE per task, delegates, tracks.
**Accountable lead:** Scotty (orchestrator) — verifies artifacts, applies approved model changes.
**Approver:** Jerry — upgrades to frontier models, access changes, anything paid.
**Budget:** $450/mo. This plan's ceiling: **$2.00**. Stop and report if a task hits 2× its estimate.

## Target end state
1. All agents default to low-cost models (unchanged from today).
2. Jerry can dial any agent up/down manually with `/model enmaas-anthropic:<id>` (already works).
3. The Router Agent can see the full team catalog and select best-fit model + LoE per task for any agent **except Scotty** (pinned to Muse Spark Open, Jerry-only).
4. Downgrades auto-apply. Upgrades to a more expensive tier need Jerry's one-tap approval.
5. Every change and every task logs to MLflow `hermes-budget-trends`.

## Ground rules (all tasks)
- Never print, log, or commit keys. Per-profile `.env` files stay `chmod 600`.
- Back up any config before editing; record the rollback path.
- Nothing is "done" until: tests pass, acceptance criteria met, **Worf security check passes**.
- Loop: build → test → fix, max 2 retries, then escalate to Scotty with what failed.
- Scotty's profile is never a target of any change.

---

## Decisions (Jerry, 2026-12-02)
- **Source of truth:** `~/.hermes/workforce-budget/` is the live copy. The repo `workforce-budget/` is the public template. Live → template sync is deliberate, never automatic.
- **Security gate:** Worf, running GLM 5.3 via `enmaas-chat`.
- **Router Agent's delegation routes (M0):** `cheap_worker` (DeepSeek V4.1 Flash) and `standard_worker` (GLM 5.3). No frontier route; frontier use goes to Jerry.

## M0 — give the Router Agent a model ladder ✅
`profiles/data/config.yaml` gained `cheap_worker` + `standard_worker` routes (backup `config.yaml.bak-M0-20261202T175321Z`; roll back by copying it back). Both routes live-probed OK.

## Known substitutions
- No test harness exists in the repo: M3.1 builds one from scratch (`node --test`, no dependencies).
- MLflow isn't reachable from Router Agent's profile yet: log to a JSONL ledger at `~/.hermes/workforce-budget/ledger.jsonl` and backfill to MLflow later.
- Validated LoE is `low`. Use `medium` only for M2.2 (the config-writing script).
- The M2.3 test target is `claude-sonnet-5-5`, not `claude-sonnet-5`.

## M1 — The Router Agent can see everything (shared live catalog)

| Task | Owner | Model + LoE (from matrix) | Acceptance criteria |
|---|---|---|---|
| M1.1 Build `scripts/catalog_refresh.py`: query EnMaaS `/v1/models` (chat + anthropic wires), merge with `workforce-budget/benchmarks.md` prices/tiers, write `~/.hermes/workforce-budget/live-catalog.json` (0600) | Scotty-CTO | GLM-5.3 : low | File lists every live model with provider, price tier, LoE support, routing tier. Script idempotent. No secrets in output. |
| M1.2 Schedule refresh every 6h (cron, script-only, no LLM) | O'Brien | DeepSeek Flash : low | Cron job exists, last run green, file timestamp fresh. |
| M1.3 Security review of M1.1/M1.2 | Worf | GLM-5.3 : medium | Signed PASS: key handling, file perms, no leakage to logs. |

## M2 — The Router Agent can act (except Scotty)

| Task | Owner | Model + LoE | Acceptance criteria |
|---|---|---|---|
| M2.1 Define `pending-model-change.json` schema: agent, current, proposed, LoE, task, est. cost delta, reason, direction (up/down) | Router Agent | DeepSeek Flash : low | Schema documented in `docs/`; rejects `scotty` as target. |
| M2.2 Build `scripts/apply_model_change.py`: validates proposal, backs up `profiles/<agent>/config.yaml`, applies, verifies effective route, logs to MLflow, writes rollback | Scotty-CTO | GLM-5.3 : medium | Unit tests: down-change applies; up-change blocked without approval flag; `scotty` always refused; rollback restores byte-identical config. |
| M2.3 Approval flow: up-changes create a draft card for Jerry; on approve, Scotty runs apply | Scotty-CTO + Iris (UX of the card) | GLM-5.3 : low | Live test: Router Agent proposes picard DeepSeek:low → claude-sonnet-5:medium, Jerry approves, change verified, logged. |
| M2.4 Security review | Worf | GLM-5.3 : medium | PASS: no privilege escalation, no key exposure, scotty guard can't be bypassed. |

## M3 — per-task best fit

| Task | Owner | Model + LoE | Acceptance criteria |
|---|---|---|---|
| M3.1 `src/router.js` reads `live-catalog.json` + `model_loe_matrix`; returns {model, provider, loe, reason} | Scotty-CTO | GLM-5.3 : low | Existing 3 smoke tests still pass + 5 new cases. |
| M3.2 Delegation hook: before Scotty delegates, ask the Router Agent/router for model+LoE and spawn with it | Scotty-CTO | GLM-5.3 : medium | Delegation log shows chosen model/LoE/reason per task. |
| M3.3 Evaluate: 10 sample tasks, router pick vs frontier baseline | Router Agent + Kirk | DeepSeek Flash : low (runs), GLM-5.3 : low (grading) | ≥ baseline quality on ≥8/10 at ≤50% cost; results in MLflow. Kirk signs acceptance. |
| M3.4 Final security review + docs update in repo | Worf, then Uhura (README/ONBOARDING) | GLM-5.3 : medium / DeepSeek : low | PASS + docs merged to `main`. |

## Reporting
The Router Agent posts a status after each milestone: done / blocked / spend so far. Blockers go to Scotty, decisions go to Jerry.
**Report back with `message_agent` to Scotty, not by posting in your own thread.** Thread posts made after the first reply never reach Scotty.

## M1.2 resolution (Jerry chose option c, 2026-12-02)
`catalog_refresh.py` reads the key from the environment first, then falls back to the macOS keychain (`enmaas-anthropic-api-key`, then `enmaas-api-key`). No key is passed into cron and nothing new is stored. `GEARBOX_NO_KEYCHAIN=1` turns the fallback off in tests. 16/16 tests pass. A real cron run of `8e9a16f55204` refreshed the catalog: 40 models, both wires 200.
