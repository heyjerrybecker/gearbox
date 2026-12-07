# M3.3 eval — 10-task PLM suite

Routed arm goes through `src/delegation_hook.js` (so the router's live pick, LoE,
skills and reason are what the ledger records). Baseline is a fixed
`claude-sonnet-5-5` at medium effort. Quality is a blind pairwise rubric grade
by `rits/zai-org/glm-5-3:low` (5 criteria x 2 = 10).

## Files
- `tasks.json` — 10 PLM fixtures + rubric + reference key facts (t1-t5 run 2026-12-03; t6-t10 added 2026-12-04)
- `lib_model.js` — EnMaaS chat/anthropic wire calls, usage→USD cost
- `run_eval.js` — suite run (routed + baseline + grading + ledger); sliceable, merges into `results.json`
- `rerun_t2.js` — corrective baseline re-run for the truncated t2 response
- `aggregate.js` — rebuilds the working-table `report.md` and the summary from `results.json`. ⚠️ `report.md` is the **final authored M3.3 report** (2026-12-04): running this or the suite again overwrites it with the generated working table
- `results.json`, `report.md` — artifacts (rows keyed by task id; t2 carries a correction record); `report.md` is the final M3.3 milestone report with the acceptance-gate table
- `out/` — raw model answers per task/variant

## Run
```bash
cd ~/gearbox
node eval/run_eval.js                      # whole 10-task suite
TASK_START=5 TASK_LIMIT=10 node eval/run_eval.js   # t6-t10 only, merged into results.json
APPEND_LEDGER=1 node eval/aggregate.js   # recompute report only
```
Key is read from the macOS keychain (`enmaas-api-key`); nothing is written to disk.
Budget guard stops the run above $0.60. `TASK_LIMIT=n` runs a prefix of the suite
and `TASK_START=n` starts at task index n (slice runs merge rows by task id, so
they extend `results.json` instead of replacing it; re-running a task supersedes
its own row while the ledger keeps every attempt). Use a scratch
`GEARBOX_LEDGER_PATH` when smoke-testing, to keep the real ledger clean.

## Notes
- `max_tokens` is 8000: Sonnet 5.5 can spend most of a 3000-token budget on
  thinking and truncate the answer. t2's first baseline attempt did exactly that;
  its record is preserved and superseded rather than deleted.
- Cost uses list prices from `live-catalog.json`; cache reads are billed at 10%.
- Nothing here is committed.
