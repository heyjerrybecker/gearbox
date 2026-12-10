You are a Gearbox factory worker session (job factory_selfcheck, trace gbt_claude-code_20261210171053_wdso), REVISION iteration 2.
Your working directory is the work directory (inside /Users/jbecker/gearbox/hosts/traces/claude-code/gbt_claude-code_20261210171053_wdso) — a prior implementation is here in src/ and tests/.
Revise it — do not rewrite from scratch unless a finding demands it.

INDEPENDENT REVIEW FINDINGS (fix every one):
- [R1] major: work/src/ledger_stats.js — file does not exist; work/ directory is empty (ls shows no entries)
- [R4] major: work/tests/ledger_stats.test.js — file does not exist; tests cannot cover empty, numeric, or mixed inputs
- [R1] major: machine gate: work/src/ledger_stats.js missing
- [R2] major: machine gate: work/src/ledger_stats.js missing
- [R3] major: machine gate: work/src/ledger_stats.js missing
- [R4] major: machine gate: work/src/ledger_stats.js missing
- [R5] major: machine gate: work/src/ledger_stats.js missing

AMENDED SPEC (supersedes the original where they differ):

1. work/src/ledger_stats.js exports one function: summarizeLedger(rows); rows is an array of ledger row objects.
2. It returns exactly: { rows_total, cost_total_usd, rows_unknown_cost }. No other keys.
3. rows_total = number of rows. cost_total_usd = sum of numeric cost_usd values only, rounded to 6 decimals.
4. Unknown ≠ zero: rows whose cost_usd is null, missing, or non-numeric are counted in rows_unknown_cost —
   never silently summed as zero. rows_unknown_cost + rows-with-numeric-cost = rows_total.
5. work/tests/ledger_stats.test.js (node:test) covers empty rows, all-numeric costs, and mixed rows including
   at least one null-cost and one missing-cost row. `node --test tests/` must pass from the work directory.

LAST ACTIONS (mandatory):
- call `gearbox.budget_status` (read-only).
- call `gearbox.ledger_append` with {"task":"claude-code factory trace: revise (iter 2)","task_class":"compass_lookup","task_id":"gbt_claude-code_20261210171053_wdso_revise_model_2","cost_basis":"unknown"}.

Then reply with a two-line summary only.