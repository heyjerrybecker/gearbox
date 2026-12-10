# Factory trace — opencode (gbt_opencode_20261210180645_kyb6)

- Job: `factory_selfcheck` · Contract: `gearbox/0.1` · Started: 2026-12-10T18:06:45.930Z (host-local wall clock)
- Verdict: **ESCALATE**
- Seed note: Worker brief omits requirement R5 (unknown ≠ zero) on purpose, so the review→revision loop has a genuine finding. Stated in every trace — never hidden.

## Steps
- **verify** — ok
- **budget** — ok
- **route** — ok
- **wire** — ok
- **budget** — ok
- **worker #1** — ok · $0.0054 (estimated) · opencode --standalone run (zai/glm-5.3)
- **machine #1** — FAILED
- **review #1** — ok · $0.0057 (estimated) · opencode --standalone run (zai/glm-5.3) · review verdict: REVISE
- **budget** — ok
- **worker #2** — ok · $0.0059 (estimated) · opencode --standalone run (zai/glm-5.3)
- **machine #2** — FAILED
- **review #2** — ok · $0.0030 (estimated) · opencode --standalone run (zai/glm-5.3) · review verdict: PASS

## Acceptance (vs the task card: implementation → independent review → revision, proven by worker + review gate + ledger)
- worker_harness_sessions: 2
- independent_review_sessions: 2
- revision_sessions: 1
- revision_leg_exercised: true
- machine_gate_final: false
- review_verdict_final: "PASS"
- final_worker_session_ok: true
- final_review_session_ok: true
- ledger_rows_total: 8
- ledger_rows_model_written_enforced_false: 4
- ledger_rows_factory_hook_enforced_true: 4
- budget_guard_steps: 3
- pass: false

## Ledger proofs (rows carrying this trace id, shared ledger)

| task_id | client | enforced | cost_basis | agent | ok |
|---|---|---|---|---|---|
| gbt_opencode_20261210180645_kyb6_implement_model_1 | opencode | false | unknown |  | true |
| gbt_opencode_20261210180645_kyb6_implement_hook_1 | opencode | true | estimated | factory:implement | true |
| gbt_opencode_20261210180645_kyb6_review_model_1 | opencode | false | unknown |  | true |
| gbt_opencode_20261210180645_kyb6_review_hook_1 | opencode | true | estimated | factory:review | true |
| gbt_opencode_20261210180645_kyb6_revise_model_2 | opencode | false | unknown |  | true |
| gbt_opencode_20261210180645_kyb6_revise_hook_2 | opencode | true | estimated | factory:revise | true |
| gbt_opencode_20261210180645_kyb6_review_model_2 | opencode | false | unknown |  | true |
| gbt_opencode_20261210180645_kyb6_review_hook_2 | opencode | true | estimated | factory:review | true |

## Honest boundaries
- Proven: opencode ran its own worker + independent reviewer sessions (fresh contexts), reached ESCALATE, and wrote 8 shared-ledger rows (4 model-written enforced:false, 4 factory-wrapped enforced:true) through contract gearbox/0.1.
- NOT proven: Host-side spend beyond this trace, Chat-mode surfaces, background autonomy, cross-session memory, Windows/Linux.
- Costs: Cost numbers are list-price estimates from measured tokens (unknown ≠ zero), not provider billing.

Spend observed (by basis): {"estimated":0.019926,"measured":0,"unknown":0}
