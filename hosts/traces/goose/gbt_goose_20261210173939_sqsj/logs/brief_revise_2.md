You are a Gearbox factory worker session (job factory_selfcheck, trace gbt_goose_20261210173939_sqsj), REVISION iteration 2.
Your working directory is the work directory (inside /Users/jbecker/gearbox/hosts/traces/goose/gbt_goose_20261210173939_sqsj) — a prior implementation is here in src/ and tests/.
Revise it — do not rewrite from scratch unless a finding demands it.

INDEPENDENT REVIEW FINDINGS (fix every one):
- [R2] major: work/src/ledger_stats.js:21-24 — return { rows_total: ..., cost_total_usd: Math.round(costTotal * 1e6) / 1e6 } — key rows_unknown_cost is entirely absent (JSDoc line 11 also declares only two return keys)
- [R5] major: work/src/ledger_stats.js:17-19 — 'if (typeof cost === "number" && Number.isFinite(cost)) { costTotal += cost; }' with no else branch: null/missing/non-numeric rows are skipped without being counted anywhere, i.e. silently treated as zero; rows_unknown_cost + rows_with_numeric_cost = rows_total is un
- [R4] minor: work/tests/ledger_stats.test.js:10,12 — 'deepStrictEqual(result, { rows_total: 0, cost_total_usd: 0 })' and Object.keys(result).sort() === ['cost_total_usd','rows_total'] pin the incomplete 2-key shape and will fail once R2/R5 are fixed; no test ever asserts rows_unknown_cost
- [R4-run] major: machine gate: node --test exit 1 :: ℹ fail 1
- [R2] major: machine gate: shape on mixed fixture: {"rows_total":5,"cost_total_usd":0.75}
- [R5] major: machine gate: unknown≠zero: {"rows_total":5,"cost_total_usd":0.75} (want unknown=3, total=0.75)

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
- call `gearbox.ledger_append` with {"task":"goose factory trace: revise (iter 2)","task_class":"compass_lookup","task_id":"gbt_goose_20261210173939_sqsj_revise_model_2","cost_basis":"unknown"}.

Then reply with a two-line summary only.

GEARBOX TOOL ACCESS: this harness has a gearbox MCP extension configured (server id "gearbox").
When a brief says "call the gearbox MCP tool X", use the matching tool in your tool list
(names appear like gearbox_route / gearbox_ledger_append / gearbox_budget_status — dots may render as underscores).