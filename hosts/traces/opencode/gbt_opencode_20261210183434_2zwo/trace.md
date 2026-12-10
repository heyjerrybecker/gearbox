# Factory trace — opencode (gbt_opencode_20261210183434_2zwo)

- Job: `factory_selfcheck` · Contract: `gearbox/0.1` · Started: 2026-12-10T18:34:34.756Z (host-local wall clock)
- Verdict: **ESCALATE**
- Seed note: Worker brief omits requirement R5 (unknown ≠ zero) on purpose, so the review→revision loop has a genuine finding. Stated in every trace — never hidden.

## Steps
- **verify** — ok
- **budget** — ok
- **route** — ok
- **wire** — ok
- **budget** — ok
- **worker #1** — FAILED · opencode --standalone run (zai/glm-5.3)
- **machine #1** — FAILED
- **review #1** — FAILED · opencode --standalone run (zai/glm-5.3) · review verdict: REVISE
- **budget** — ok
- **worker #2** — FAILED · opencode --standalone run (zai/glm-5.3)
- **machine #2** — FAILED
- **review #2** — FAILED · opencode --standalone run (zai/glm-5.3) · review verdict: REVISE
- **budget** — ok
- **worker #3** — FAILED · opencode --standalone run (zai/glm-5.3)
- **machine #3** — FAILED
- **review #3** — FAILED · opencode --standalone run (zai/glm-5.3) · review verdict: REVISE

## Acceptance (vs the task card: implementation → independent review → revision, proven by worker + review gate + ledger)
- worker_harness_sessions: 3
- independent_review_sessions: 3
- revision_sessions: 2
- revision_leg_exercised: true
- machine_gate_final: false
- review_verdict_final: "REVISE"
- final_worker_session_ok: false
- final_review_session_ok: false
- ledger_rows_total: 6
- ledger_rows_model_written_enforced_false: 0
- ledger_rows_factory_hook_enforced_true: 6
- budget_guard_steps: 4
- pass: false

## Ledger proofs (rows carrying this trace id, shared ledger)

| task_id | client | enforced | cost_basis | agent | ok |
|---|---|---|---|---|---|
| gbt_opencode_20261210183434_2zwo_implement_hook_1 | opencode | true | unknown | factory:implement | false |
| gbt_opencode_20261210183434_2zwo_review_hook_1 | opencode | true | unknown | factory:review | false |
| gbt_opencode_20261210183434_2zwo_revise_hook_2 | opencode | true | unknown | factory:revise | false |
| gbt_opencode_20261210183434_2zwo_review_hook_2 | opencode | true | unknown | factory:review | false |
| gbt_opencode_20261210183434_2zwo_revise_hook_3 | opencode | true | unknown | factory:revise | false |
| gbt_opencode_20261210183434_2zwo_review_hook_3 | opencode | true | unknown | factory:review | false |

## Honest boundaries
- Proven: opencode ran its own worker + independent reviewer sessions (fresh contexts), reached ESCALATE, and wrote 6 shared-ledger rows (0 model-written enforced:false, 6 factory-wrapped enforced:true) through contract gearbox/0.1.
- NOT proven: Host-side spend beyond this trace, Chat-mode surfaces, background autonomy, cross-session memory, Windows/Linux.
- Costs: Cost numbers are list-price estimates from measured tokens (unknown ≠ zero), not provider billing.

Spend observed (by basis): {"estimated":0,"measured":0,"unknown":0}
