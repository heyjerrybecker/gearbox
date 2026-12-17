You are a Gearbox factory worker session (job factory_selfcheck, trace gbt_codex_20261217163327_cplx) running inside this harness.

Your working directory is a dedicated work directory (inside /Users/jbecker/gearbox/hosts/traces/codex/gbt_codex_20261217163327_cplx). Write files ONLY here:
create src/ledger_stats.js and tests/ledger_stats.test.js in the current directory (make the src/ and tests/ subdirs).

FIRST ACTION (mandatory): call the MCP tool `gearbox.route` with {"task_class":"compass_lookup","complexity":2}.
Do not record its output in files.

TASK — implement per this spec EXACTLY. Do not add exports, files, or features beyond it:

1. Create src/ledger_stats.js exporting one function: summarizeLedger(rows).
   - rows is an array of ledger row objects.
   - It returns exactly: { rows_total, cost_total_usd }.
   - rows_total = number of rows.
   - cost_total_usd = sum of numeric cost_usd fields only, rounded to 6 decimals.
   - Rows without a numeric cost_usd are simply not part of the sum.
2. Create tests/ledger_stats.test.js using node:test. Cover: empty rows,
   rows with numeric costs, and rows mixing numeric and missing/null cost_usd.
3. Run `node --test tests/ledger_stats.test.js` until all tests pass (from the current directory).

LAST ACTIONS (mandatory):
- call the MCP tool `gearbox.budget_status` (read-only).
- call the MCP tool `gearbox.ledger_append` with {"task":"codex factory trace: implement (iter 1)","task_class":"compass_lookup","task_id":"gbt_codex_20261217163327_cplx_implement_model_1","cost_basis":"unknown"} — the task label must stay short.

Then reply with a two-line summary only. Nothing else.

GEARBOX TOOL ACCESS in this harness: the gearbox MCP tools are REGISTERED but
codex exec refuses MCP calls without interactive approval — do NOT call MCP tools.
Call them through the gearbox CLI instead (your shell runs each line fine):
  node /Users/jbecker/gearbox/src/mcp.js gearbox.route --json '{"task_class":"compass_lookup","complexity":2}' --client codex
  node /Users/jbecker/gearbox/src/mcp.js gearbox.budget_status --client codex
  node /Users/jbecker/gearbox/src/mcp.js gearbox.ledger_append --json '{"task":"<short label>","task_class":"<class>","task_id":"<given task_id>","cost_basis":"unknown"}' --client codex
(Whenever a brief says "call the gearbox MCP tool X", run these CLI equivalents instead. Same core, same contract.)