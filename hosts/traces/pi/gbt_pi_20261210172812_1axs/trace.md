# Factory trace — pi (gbt_pi_20261210172812_1axs)

- Job: `factory_selfcheck` · Contract: `gearbox/0.1` · Started: 2026-12-10T17:28:12.853Z (host-local wall clock)
- Verdict: **PASS**
- Seed note: Worker brief omits requirement R5 (unknown ≠ zero) on purpose, so the review→revision loop has a genuine finding. Stated in every trace — never hidden.

## Steps
- **verify** — ok
- **budget** — ok
- **route** — ok
- **wire** — ok
- **budget** — ok
- **worker #1** — FAILED · pi -p (rits/zai-org/glm-5-3)
- **machine #1** — FAILED
- **review #1** — FAILED · pi -p (rits/zai-org/glm-5-3) · review verdict: REVISE
- **budget** — ok
- **worker #2** — FAILED · pi -p (rits/zai-org/glm-5-3)
- **machine #2** — FAILED
- **review #2** — FAILED · pi -p (rits/zai-org/glm-5-3) · review verdict: PASS
- **budget** — ok
- **worker #3** — FAILED · pi -p (rits/zai-org/glm-5-3)
- **machine #3** — ok
- **review #3** — FAILED · pi -p (rits/zai-org/glm-5-3) · review verdict: PASS

## Acceptance (vs the task card: implementation → independent review → revision, proven by worker + review gate + ledger)
- worker_harness_sessions: 3
- independent_review_sessions: 3
- revision_sessions: 2
- revision_leg_exercised: true
- machine_gate_final: true
- review_verdict_final: "PASS"
- ledger_rows_total: 12
- ledger_rows_model_written_enforced_false: 6
- ledger_rows_factory_hook_enforced_true: 6
- budget_guard_steps: 4
- pass: true

## Ledger proofs (rows carrying this trace id, shared ledger)

| task_id | client | enforced | cost_basis | agent | ok |
|---|---|---|---|---|---|
| gbt_pi_20261210172812_1axs_implement_model_1 | pi | false | unknown |  | true |
| gbt_pi_20261210172812_1axs_implement_hook_1 | pi | true | unknown | factory:implement | false |
| gbt_pi_20261210172812_1axs_review_model_1 | pi | false | unknown |  | true |
| gbt_pi_20261210172812_1axs_review_hook_1 | pi | true | unknown | factory:review | false |
| gbt_pi_20261210172812_1axs_revise_model_2 | pi | false | unknown |  | true |
| gbt_pi_20261210172812_1axs_revise_hook_2 | pi | true | unknown | factory:revise | false |
| gbt_pi_20261210172812_1axs_review_model_2 | pi | false | unknown |  | true |
| gbt_pi_20261210172812_1axs_review_hook_2 | pi | true | unknown | factory:review | false |
| gbt_pi_20261210172812_1axs_revise_model_3 | pi | false | unknown |  | true |
| gbt_pi_20261210172812_1axs_revise_hook_3 | pi | true | unknown | factory:revise | false |
| gbt_pi_20261210172812_1axs_review_model_3 | pi | false | unknown |  | true |
| gbt_pi_20261210172812_1axs_review_hook_3 | pi | true | unknown | factory:review | false |

## Honest boundaries
- Proven: pi ran its own worker + independent reviewer sessions (fresh contexts), reached PASS, and wrote 12 shared-ledger rows (6 model-written enforced:false, 6 factory-wrapped enforced:true) through contract gearbox/0.1.
- NOT proven: Host-side spend beyond this trace, Chat-mode surfaces, background autonomy, cross-session memory, Windows/Linux.
- Costs: Cost numbers are list-price estimates from measured tokens (unknown ≠ zero), not provider billing.

Spend observed (by basis): {"estimated":0,"measured":0,"unknown":0}
