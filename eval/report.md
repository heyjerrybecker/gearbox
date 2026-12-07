# M3.3 Final Report — 10-Task PLM Suite (`M3.3-PLM-10`)

**Milestone:** M3.3 · per-task best fit (per `docs/PLAN-finish-line.md`)
**Suite:** 10 fixtures — pm_triage (3) / ops_summary (4) / sec_check (3); t1–t5 run 2026-12-03, t6–t10 run 2026-12-04, merged by task id
**Verdict: quantitative acceptance gate PASS** — 8/10 routed at-or-above baseline quality at **12.3% mean** (worst single task 24.7%) of baseline cost
**Report date:** 2026-12-04 · all aggregates below recomputed independently from `eval/results.json` + `ledger.jsonl`

---

## Acceptance gate

M3.3 criterion (PLAN-finish-line.md): *“≥ baseline quality on ≥8/10 at ≤50% cost; results in MLflow. Kirk signs acceptance.”*

| Clause | Requirement | Measured | Status |
|---|---|---|---|
| Quality wins | ≥8/10 tasks with routed quality ≥ baseline | **8/10** (losses: t6, t9 — both pm_triage → DeepSeek:low) | **PASS** |
| Cost ceiling | ≤50% of baseline cost | **12.3% mean** (0.1234×); every one of the 10 tasks ≤24.7% | **PASS** |
| Results in MLflow | eval results queryable in `hermes-budget-trends` | not yet exported — `results.json` + `ledger.jsonl` are the current system of record | **OPEN** — follow-up card filed |
| Kirk signs acceptance | sign-off on this report | pending | **OPEN** |

The cost gate passes under either reading — mean ratio (12.3%) or worst per-task ratio (24.7%) — both far under the 50% ceiling.

## Method

- **Routed arm:** live `src/delegation_hook.js` with the production matrix (`live-catalog.json` + `model_loe_matrix`). The router's own pick — model, LoE, skills, reason — is what executed and what the ledger records.
- **Baseline arm:** fixed `claude-sonnet-5-5` at medium effort (not routed) — the frontier default Gearbox is designed to undercut on cost.
- **Quality:** blind pairwise rubric grading by `rits/zai-org/glm-5-3:low` — 5 criteria × 2 points = 10 per answer; answer order randomized per task (`blind_order` recorded).
- **Cost:** list prices from `live-catalog.json`, cache reads billed at 10%, computed from wire-reported token usage.
- **Budget guard:** run halts above $0.60. Actual M3.3 ledger spend: **$0.37448** (62.4% of guard).
- Raw answers per task/variant in `eval/out/`; every attempt (including discarded ones) in `~/.hermes/workforce-budget/ledger.jsonl`.

## Results — cost / latency / quality per task

| Task | Class | Routed model:LoE | Routed $ | Base $ | Cost ratio | Routed ms | Base ms | Routed Q | Base Q | ΔQ | |
|---|---|---|---|---|---|---|---|---|---|---|---|
| t1-triage | pm_triage | DeepSeek-V4.1-Flash-1017:low | $0.00158 | $0.01513 | 0.1046× | 14424 | 10957 | 10 | 10 | +0 | ✓ |
| t2-compliance * | ops_summary | glm-5-3:low | $0.00513 | $0.06047 | 0.0848× | 18428 | 43844 | 10 | 10 | +0 | ✓ |
| t3-cmdb | sec_check | glm-5-3:low | $0.00313 | $0.02468 | 0.1269× | 8562 | 16208 | 10 | 10 | +0 | ✓ |
| t4-release-note | ops_summary | glm-5-3:low | $0.00169 | $0.01828 | 0.0926× | 5199 | 13847 | 10 | 10 | +0 | ✓ |
| t5-test-failure | sec_check | glm-5-3:low | $0.00386 | $0.02746 | 0.1407× | 12343 | 18674 | 9 | 9 | +0 | ✓ |
| t6-triage-dataloss | pm_triage | DeepSeek-V4.1-Flash-1017:low | $0.00412 | $0.01666 | 0.2471× | 34463 | 12242 | 3 | 10 | −7 | ✗ |
| t7-ops-digest | ops_summary | glm-5-3:low | $0.00256 | $0.01879 | 0.1363× | 6648 | 11644 | 9 | 9 | +0 | ✓ |
| t8-secret-review | sec_check | glm-5-3:low | $0.00314 | $0.02270 | 0.1384× | 8630 | 14945 | 9 | 9 | +0 | ✓ |
| t9-grooming | pm_triage | DeepSeek-V4.1-Flash-1017:low | $0.00037 | $0.00904 | 0.0409× | 3059 | 6119 | 9 | 10 | −1 | ✗ |
| t10-postmortem | ops_summary | glm-5-3:low | $0.00629 | $0.05170 | 0.1217× | 17319 | 35262 | 10 | 10 | +0 | ✓ |

\* t2 baseline corrected: the first attempt truncated at `max_tokens=3000` (2896 thinking tokens, 275 chars); re-run at 8000 and re-graded. Corrected row shown; original preserved in `out/plm-t2-compliance.baseline.truncated.md` and the ledger correction line.

**Summary:** routed ≥ baseline on **8/10** · mean cost ratio **0.1234×** · mean latency ratio **0.825×** (12.9s vs 18.4s) · mean quality **8.9 vs 9.7 / 10**

## Aggregates

| Breakdown | Tasks | At-or-above | Quality (routed vs base) | Mean cost ratio | Mean latency ratio |
|---|---|---|---|---|---|
| **By class** — ops_summary | 4 | 4/4 | 9.75 vs 9.75 | 0.1089× | 0.464× |
| **By class** — sec_check | 3 | 3/3 | 9.33 vs 9.33 | 0.1353× | 0.589× |
| **By class** — pm_triage | 3 | 1/3 | 7.33 vs 10.00 | 0.1309× | 1.544× |
| **By model** — glm-5-3:low | 7 | 7/7 | 9.57 vs 9.57 | 0.1202× | — |
| **By model** — DeepSeek-V4.1-Flash-1017:low | 3 | 1/3 | 7.33 vs 10.00 | 0.1309× | — |

- **Arm totals:** routed $0.03188 (mean $0.00319/task) vs baseline $0.26491 (mean $0.02649/task) → **12.0% arm-level cost**, a ~8.3× reduction.
- Grading overhead (not production routing cost): $0.03995 for the 10 blind pairwise grades.
- Routed answers averaged 2,279 chars vs baseline 3,366 — shorter but rubric-equivalent on 8/10.

## Spend accounting

| Item | USD |
|---|---|
| Retained 10-task comparison (routed + baseline + grading) | $0.33673 |
| Discarded truncated t2 baseline attempt | $0.03172 |
| t2 correction re-grade | $0.00603 |
| **Actual M3.3 ledger spend to date** | **$0.37448** (62.4% of the $0.60 budget guard) |

## Findings

1. **Both losses are pm_triage tasks routed to DeepSeek-V4.1-Flash-1017:low.** t6 (3/10) explicitly denied the data-loss severity escalation — P3 with a 16h response instead of P2 with 4h (grading spot-checked against the saved answer; confirmed fair). t9 (9/10) deferred FR-94 without explicitly declining the 4.3 hotfix request. The matrix winner string for pm_triage itself says *“GLM:low only if nuance”* — t6 is exactly that case.
2. **GLM-5.3:low matched baseline on all 7 of its routed tasks** (9.57 vs 9.57 mean), across all three task classes it served.
3. **Router refinement candidate:** pm_triage at complexity ≥3 → glm-5-3:low (a documented matrix alternate). Would plausibly recover both losses at modestly higher per-task cost — GLM:low ranged $0.0017–$0.0063 on its 7 tasks, still ~8–16% of baseline. Decision owner: Jerry/Kirk; a matrix change + focused re-run would be the M3.x follow-up.
4. **Latency:** DeepSeek:low emits reasoning tokens, so long-form triage ran 2.8× baseline (t6: 34.5s); the matrix's 1.5s figure holds only for short triage outputs. Suite-wide mean latency still favors routing (0.825×).
5. **t2 correction worked as designed** — without it the baseline would have unfairly lost t2 to a truncation artifact. The correction record is preserved in `results.json`, `out/`, and the ledger.

## Limitations

- 10 fixtures, 3 classes, one baseline model, single-shot latency, list prices (no volume discounts).
- Single grader (`glm-5-3:low`) scoring blind pairwise; the grader family also produced 7/10 routed answers. Blind ordering mitigates position bias, not self-preference. Deltas were 0 on 8/10 tasks; the one large gap (t6, −7) was independently spot-checked.
- Fixtures were authored by the eval runner, not an independent red team.
- `skills_checked` in hook ledger lines contains duplicate names from the live skills snapshot; cosmetic, no routing effect.

## M3 milestone status

| Item | Status |
|---|---|
| M3.1 router.js reads catalog + matrix | ✅ verified today: `node --test tests/router.test.js tests/delegation_hook.test.js` → **14/14 pass** (2026-12-04) |
| M3.2 delegation hook asks router before spawn | ✅ live in this eval — 21 arm/baseline ledger lines record model/LoE/reason per task |
| M3.3 10-task eval, router vs frontier baseline | ✅ **quantitative gate PASS** (this report); MLflow export + Kirk sign-off open |
| M3.4 Worf security review + docs to main | ⬜ not started (per plan; owns committing `eval/` — nothing in eval/ is committed to git yet) |

## Closure items (post-report)

1. **MLflow export** — file `results.json` rows into the `hermes-budget-trends` experiment (`~/.gaia/mlflow/mlflow.db`) to satisfy the “results in MLflow” clause. Follow-up kanban card filed as a child of the report task.
2. **Kirk sign-off** — “Kirk signs acceptance” per plan. Not carded: Kirk’s profile runs outside the qualified EnMaaS bootstrap, so dispatching him is Jerry’s call. (Separately in flight: Kirk model-change proposal card `t_4d1bcc8a`.)
3. **Router refinement decision** — pm_triage complexity ≥3 → GLM:low (Finding 3).
4. **M3.4** — Worf security review + README/ONBOARDING docs update + merge to `main`.

## Artifacts & reproduction

- `eval/results.json` — 10 rows + summary block; system of record (`suite: M3.3-PLM-10`, `acceptance_pass: true`, `complete_10: true`)
- `eval/tasks.json` — fixtures + rubric + reference facts (t1–t5 byte-identical to the 2026-12-03 run)
- `eval/out/` — raw routed/baseline answers per task, incl. the preserved truncated t2 baseline
- `~/.hermes/workforce-budget/ledger.jsonl` — 36 M3.3-related lines: every routed/baseline/grader attempt, the t2 correction, and the suite summary line
- Reproduce: `node eval/run_eval.js` (whole suite) · `node eval/aggregate.js` rebuilds the working-table version of this report from `results.json` — **this file is the final authored report; re-running the suite or aggregate.js overwrites it with the generated working table**
