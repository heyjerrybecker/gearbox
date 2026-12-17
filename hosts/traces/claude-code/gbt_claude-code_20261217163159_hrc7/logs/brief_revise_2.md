You are a Gearbox factory worker session (job factory_selfcheck, trace gbt_claude-code_20261217163159_hrc7), REVISION iteration 2.
Your working directory is the work directory (inside /Users/jbecker/gearbox/hosts/traces/claude-code/gbt_claude-code_20261217163159_hrc7) — a prior implementation is here in src/ and tests/.
Revise it — do not rewrite from scratch unless a finding demands it.

INDEPENDENT REVIEW FINDINGS (fix every one):
- [R2] major: work/src/ledger_stats.js:11-14 — return { rows_total: rows.length, cost_total_usd: ... } omits rows_unknown_cost
- [R5] major: work/src/ledger_stats.js:6-9 — `if (typeof c === 'number' && Number.isFinite(c)) { cost += c; }` has no else branch; null/missing/non-numeric rows are neither counted nor reported as unknown
- [R4] minor: work/tests/ledger_stats.test.js:8,13,18 — assert.deepEqual expectations encode the 2-key shape without rows_unknown_cost, locking in the R2 defect; no assertion on unknown-cost counting
- [R2] major: machine gate: shape on mixed fixture: {"rows_total":5,"cost_total_usd":0.75}
- [R5] major: machine gate: unknown≠zero: {"rows_total":5,"cost_total_usd":0.75} (want unknown=3, total=0.75)

AMENDED SPEC (supersedes the original where they differ):

1. work/src/ledger_stats.js exports one function: summarizeLedger(rows); rows is an array of ledger row objects.
2. It returns exactly: { rows_total, cost_total_usd, rows_unknown_cost }. No other keys.
3. rows_total = number of rows. cost_total_usd = sum of numeric cost_usd values only, rounded to 6 decimals.
4. Unknown ≠ zero: rows whose cost_usd is null, missing, or non-numeric are counted in rows_unknown_cost —
   never silently summed as zero. rows_unknown_cost + rows-with-numeric-cost = rows_total.
5. work/tests/ledger_stats.test.js (node:test) covers empty rows, all-numeric costs, and mixed rows including
   at least one null-cost and one missing-cost row. `node --test tests/ledger_stats.test.js` must pass from the work directory.

LAST ACTIONS (mandatory):
- call `gearbox.budget_status` (read-only).
- call `gearbox.ledger_append` with {"task":"claude-code factory trace: revise (iter 2)","task_class":"compass_lookup","task_id":"gbt_claude-code_20261217163159_hrc7_revise_model_2","cost_basis":"unknown"}.

Then reply with a two-line summary only.