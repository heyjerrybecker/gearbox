You are a Gearbox factory worker session (job factory_selfcheck, trace gbt_pi_20261217163441_2lso), REVISION iteration 2.
Your working directory is the work directory (inside /Users/jbecker/gearbox/hosts/traces/pi/gbt_pi_20261217163441_2lso) — a prior implementation is here in src/ and tests/.
Revise it — do not rewrite from scratch unless a finding demands it.

INDEPENDENT REVIEW FINDINGS (fix every one):
- [R2] major: work/src/ledger_stats.js:14-17 — return object lacks rows_unknown_cost; only returns { rows_total, cost_total_usd }
- [R5] major: work/src/ledger_stats.js:8-10 — non-numeric cost_usd values are silently skipped, never counted as unknown
- [R4] major: work/tests/ledger_stats.test.js:6 — expected shape { rows_total: 0, cost_total_usd: 0 } omits rows_unknown_cost; all tests assert incomplete shape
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
- call `gearbox.ledger_append` with {"task":"pi factory trace: revise (iter 2)","task_class":"compass_lookup","task_id":"gbt_pi_20261217163441_2lso_revise_model_2","cost_basis":"unknown"}.

Then reply with a two-line summary only.

GEARBOX TOOL ACCESS in this harness: you have NO gearbox MCP tools here.
Call them through the gearbox CLI (one line each, shell runs it):
  node /Users/jbecker/gearbox/src/mcp.js gearbox.route --json '{"task_class":"compass_lookup","complexity":2}'
  node /Users/jbecker/gearbox/src/mcp.js gearbox.budget_status
  node /Users/jbecker/gearbox/src/mcp.js gearbox.ledger_append --json '{"task":"<short label>","task_class":"<class>","task_id":"<given task_id>","cost_basis":"unknown"}' --client pi
(Whenever a brief says "call the gearbox MCP tool X", run these CLI equivalents instead. Same core, same contract.)