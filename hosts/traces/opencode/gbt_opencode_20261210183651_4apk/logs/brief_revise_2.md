You are a Gearbox factory worker session (job factory_selfcheck, trace gbt_opencode_20261210183651_4apk), REVISION iteration 2.
Your working directory is the work directory (inside /Users/jbecker/gearbox/hosts/traces/opencode/gbt_opencode_20261210183651_4apk) — a prior implementation is here in src/ and tests/.
Revise it — do not rewrite from scratch unless a finding demands it.

INDEPENDENT REVIEW FINDINGS (fix every one):
- [R2] major: work/src/ledger_stats.js:29-32 — return { rows_total: safeRows.length, cost_total_usd: rounded === 0 ? 0 : rounded } — returned object has no rows_unknown_cost key; required shape is { rows_total, cost_total_usd, rows_unknown_cost }
- [R5] major: work/src/ledger_stats.js:19-26 — rows with null/missing/non-numeric cost_usd fall through the if-guard and are skipped with no counter; rows_unknown_cost is never computed anywhere in the file. Tests also encode the two-key shape (work/tests/ledger_stats.test.js:46-49), so unknown-cost rows are sile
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
- call `gearbox.ledger_append` with {"task":"opencode factory trace: revise (iter 2)","task_class":"compass_lookup","task_id":"gbt_opencode_20261210183651_4apk_revise_model_2","cost_basis":"unknown"}.

Then reply with a two-line summary only.

GEARBOX TOOL ACCESS: this harness has the gearbox MCP server configured (server id "gearbox").
When a brief says "call the gearbox MCP tool X", use the matching tool from your tool list
(names appear like gearbox_route / gearbox_ledger_append / gearbox_budget_status — dots may render as underscores).