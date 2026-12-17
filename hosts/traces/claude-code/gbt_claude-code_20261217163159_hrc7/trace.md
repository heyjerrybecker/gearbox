# Factory trace — claude-code (gbt_claude-code_20261217163159_hrc7)

- Job: `factory_selfcheck` · Contract: `gearbox/0.1` · Started: 2026-12-17T16:31:59.916Z (host-local wall clock)
- Verdict: **PASS**
- Seed note: Worker brief omits requirement R5 (unknown ≠ zero) on purpose, so the review→revision loop has a genuine finding. Stated in every trace — never hidden.

## Steps
- **verify** — ok
- **budget** — ok
- **route** — ok
- **wire** — ok
- **budget** — ok
- **worker #1** — ok · $0.0065 (estimated) · claude -p (claude-haiku-5-5)
- **machine #1** — FAILED
- **review #1** — ok · $0.0040 (estimated) · claude -p (claude-haiku-5-5) · review verdict: REVISE
- **budget** — ok
- **worker #2** — ok · $0.0069 (estimated) · claude -p (claude-haiku-5-5)
- **machine #2** — ok
- **review #2** — ok · $0.0052 (estimated) · claude -p (claude-haiku-5-5) · review verdict: PASS

## Acceptance (vs the task card: implementation → independent review → revision, proven by worker + review gate + ledger)
- worker_harness_sessions: 2
- independent_review_sessions: 2
- revision_sessions: 1
- revision_leg_exercised: true
- machine_gate_final: true
- review_verdict_final: "PASS"
- final_worker_session_ok: true
- final_review_session_ok: true
- ledger_rows_total: 14
- ledger_rows_model_written_enforced_false: 4
- ledger_rows_factory_hook_enforced_true: 10
- budget_guard_steps: 3
- pass: true

## Ledger proofs (rows carrying this trace id, shared ledger)

| task_id | client | enforced | cost_basis | agent | ok |
|---|---|---|---|---|---|
| gbt_claude-code_20261217163159_hrc7_posttooluse_mxrs2f2fjs4 | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261217163159_hrc7_posttooluse_mxrs2g3l5zq | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261217163159_hrc7_implement_model_1 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261217163159_hrc7_implement_hook_1 | claude-code | true | estimated | factory:implement | true |
| gbt_claude-code_20261217163159_hrc7_posttooluse_mxrs2smgfgo | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261217163159_hrc7_review_model_1 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261217163159_hrc7_review_hook_1 | claude-code | true | estimated | factory:review | true |
| gbt_claude-code_20261217163159_hrc7_posttooluse_mxrs2ztjktz | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261217163159_hrc7_posttooluse_mxrs30yqzjg | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261217163159_hrc7_revise_model_2 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261217163159_hrc7_revise_hook_2 | claude-code | true | estimated | factory:revise | true |
| gbt_claude-code_20261217163159_hrc7_posttooluse_mxrs3d5oxzf | claude-code | true | unknown | hook:posttooluse | true |
| gbt_claude-code_20261217163159_hrc7_review_model_2 | claude-code | false | unknown |  | true |
| gbt_claude-code_20261217163159_hrc7_review_hook_2 | claude-code | true | estimated | factory:review | true |

## Honest boundaries
- Proven: claude-code ran its own worker + independent reviewer sessions (fresh contexts), reached PASS, and wrote 14 shared-ledger rows (4 model-written enforced:false, 10 factory-wrapped enforced:true) through contract gearbox/0.1.
- NOT proven: Host-side spend beyond this trace, Chat-mode surfaces, background autonomy, cross-session memory, Windows/Linux.
- Costs: Cost numbers are list-price estimates from measured tokens (unknown ≠ zero), not provider billing.

Spend observed (by basis): {"estimated":0.02257,"measured":0,"unknown":0}
