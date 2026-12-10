# Factory trace — claude-code (gbt_claude-code_20261210171829_rt2l)

- Job: `factory_selfcheck` · Contract: `gearbox/0.1` · Started: 2026-12-10T17:18:29.836Z (host-local wall clock)
- Verdict: **PASS**
- Seed note: Worker brief omits requirement R5 (unknown ≠ zero) on purpose, so the review→revision loop has a genuine finding. Stated in every trace — never hidden.

## Steps
- **verify** — ok
- **budget** — ok
- **route** — ok
- **wire** — ok
- **budget** — ok
- **worker #1** — ok · $0.0051 (estimated) · claude -p (claude-haiku-5-5)
- **machine #1** — FAILED
- **review #1** — ok · $0.0027 (estimated) · claude -p (claude-haiku-5-5) · review verdict: REVISE
- **budget** — ok
- **worker #2** — ok · $0.0038 (estimated) · claude -p (claude-haiku-5-5)
- **machine #2** — FAILED
- **review #2** — ok · $0.0033 (estimated) · claude -p (claude-haiku-5-5) · review verdict: PASS
- **budget** — ok
- **worker #3** — ok · $0.0037 (estimated) · claude -p (claude-haiku-5-5)
- **machine #3** — ok
- **review #3** — ok · $0.0038 (estimated) · claude -p (claude-haiku-5-5) · review verdict: PASS

## Acceptance (vs the task card: implementation → independent review → revision, proven by worker + review gate + ledger)
- worker_harness_sessions: 3
- independent_review_sessions: 3
- revision_sessions: 2
- revision_leg_exercised: true
- machine_gate_final: true
- review_verdict_final: "PASS"
- ledger_rows_total: 18
- ledger_rows_model_written_enforced_false: 6
- ledger_rows_factory_hook_enforced_true: 12
- budget_guard_steps: 4
- pass: true

## Ledger proofs (rows carrying this trace id, shared ledger)

| task_id | client | enforced | cost_basis | agent | ok |
|---|---|---|---|---|---|
| gbt_claude-code_20261210171829_rt2l_implement_model_1 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261210171829_rt2l_implement_hook_1 | claude-code | true | estimated | factory:implement | true |
| gbt_claude-code_20261210171829_rt2l_posttooluse_mxhto9lr1cw | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261210171829_rt2l_review_model_1 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261210171829_rt2l_review_hook_1 | claude-code | true | estimated | factory:review | true |
| gbt_claude-code_20261210171829_rt2l_posttooluse_mxhtp52lok7 | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261210171829_rt2l_posttooluse_mxhtp76lbxj | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261210171829_rt2l_revise_model_2 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261210171829_rt2l_revise_hook_2 | claude-code | true | estimated | factory:revise | true |
| gbt_claude-code_20261210171829_rt2l_posttooluse_mxhtq72fqj0 | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261210171829_rt2l_review_model_2 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261210171829_rt2l_review_hook_2 | claude-code | true | estimated | factory:review | true |
| gbt_claude-code_20261210171829_rt2l_posttooluse_mxhtqg1ynf6 | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261210171829_rt2l_revise_model_3 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261210171829_rt2l_revise_hook_3 | claude-code | true | estimated | factory:revise | true |
| gbt_claude-code_20261210171829_rt2l_posttooluse_mxhtqt9hvc1 | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261210171829_rt2l_review_model_3 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261210171829_rt2l_review_hook_3 | claude-code | true | estimated | factory:review | true |

## Honest boundaries
- Proven: claude-code ran its own worker + independent reviewer sessions (fresh contexts), reached PASS, and wrote 18 shared-ledger rows (6 model-written enforced:false, 12 factory-wrapped enforced:true) through contract gearbox/0.1.
- NOT proven: Host-side spend beyond this trace, Chat-mode surfaces, background autonomy, cross-session memory, Windows/Linux.
- Costs: Cost numbers are list-price estimates from measured tokens (unknown ≠ zero), not provider billing.

Spend observed (by basis): {"estimated":0.022319,"measured":0,"unknown":0}
