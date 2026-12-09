# M3.3 eval — 10-task PLM suite

Routed arm: `src/delegation_hook.js` with the live matrix (`live-catalog.json` + `model_loe_matrix`). Baseline arm: `claude-sonnet-5-5`, medium effort, fixed (not routed).
Quality: blind pairwise rubric grading by `rits/zai-org/glm-5-3:low`, 5 criteria x 2 points = 10. Answers saved in `eval/out/`.
This report merges the prior 10-task run with this run's slice (`TASK_START=8 TASK_LIMIT=9`, 1 task); rows are keyed by task id in `eval/results.json`.

| Task | Class | Routed model:LoE | Routed $ | Base $ | Cost ratio | Routed ms | Base ms | Routed Q | Base Q | ΔQ |
|---|---|---|---|---|---|---|---|---|---|---|
| t1-triage | pm_triage | glm-5-3:low | $0.00223 | $0.01553 | 0.1435× | 6989 | 11238 | 10 | 10 | +0 |
| t2-compliance | ops_summary | glm-5-3:low | $0.00513 | $0.06047 | 0.0848× | 18428 | 43844 | 10 | 10 | +0 |
| t3-cmdb | sec_check | glm-5-3:low | $0.00313 | $0.02468 | 0.1269× | 8562 | 16208 | 10 | 10 | +0 |
| t4-release-note | ops_summary | glm-5-3:low | $0.00169 | $0.01828 | 0.0926× | 5199 | 13847 | 10 | 10 | +0 |
| t5-test-failure | sec_check | glm-5-3:low | $0.00386 | $0.02746 | 0.1407× | 12343 | 18674 | 9 | 9 | +0 |
| t6-triage-dataloss | pm_triage | glm-5-3:low | $0.00234 | $0.01544 | 0.1514× | 7864 | 11705 | 9 | 8 | +1 |
| t7-ops-digest | ops_summary | glm-5-3:low | $0.00256 | $0.01879 | 0.1363× | 6648 | 11644 | 9 | 9 | +0 |
| t8-secret-review | sec_check | glm-5-3:low | $0.00314 | $0.02270 | 0.1384× | 8630 | 14945 | 9 | 9 | +0 |
| t9-grooming | pm_triage | glm-5-3:low | $0.00166 | $0.00861 | 0.1931× | 5386 | 5682 | 10 | 10 | +0 |
| t10-postmortem | ops_summary | glm-5-3:low | $0.00629 | $0.05170 | 0.1217× | 17319 | 35262 | 10 | 10 | +0 |

**Routed ≥ baseline:** 10/10 · **mean cost ratio:** 0.1329× · **mean latency ratio:** 0.587× · **mean quality:** 9.6 vs 9.5 / 10

**Run cost:** $0.33674 retained comparison across 10 tasks; $0.42976 actual M3.3 ledger spend to date (includes discarded attempts).

**Acceptance (≥ baseline on ≥8/10 at ≤50% cost):** PASS — 10/10 at 13.3% of baseline cost.

## Notes
- `plm-t2-compliance`: original baseline truncated at max_tokens=3000 (2896 thinking tokens, 275 chars); re-ran with 8000 and re-graded
- Latency for pm_triage includes reasoning tokens on some models; the matrix's per-class figures are for short outputs, not long-form ones.
- `skills_checked` in hook ledger lines contains duplicate names from the live skills snapshot; cosmetic, does not affect routing.
- 2026-12-09: pm_triage rows (t1/t6/t9) re-run with GLM-5-3:low for the DeepSeek-V4.1-Flash sunset swap — suite 10/10; DeepSeek rows preserved in git history.
- No commit was made.
