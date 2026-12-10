# Factory trace — claude-code (gbt_claude-code_20261210171053_wdso)

- Job: `factory_selfcheck` · Contract: `gearbox/0.1` · Started: 2026-12-10T17:10:53.309Z (host-local wall clock)
- Verdict: **FACTORY_ERROR**
- Seed note: Worker brief omits requirement R5 (unknown ≠ zero) on purpose, so the review→revision loop has a genuine finding. Stated in every trace — never hidden.

## Steps
- **verify** — ok
- **budget** — ok
- **route** — ok
- **wire** — ok
- **worker #1** — ok · $0.0057 (estimated) · claude -p (claude-haiku-5-5)
- **machine #1** — FAILED
- **review #1** — ok · $0.0049 (estimated) · claude -p (claude-haiku-5-5) · review verdict: REVISE
- **worker #2** — ok · $0.0069 (estimated) · claude -p (claude-haiku-5-5)


Spend observed (by basis): {"estimated":0.017501,"measured":0,"unknown":0}

## Factory error
```
TypeError: Cannot read properties of undefined (reading 'split')
    at Object.selfcheckMachineChecks [as machineChecks] (/Users/jbecker/gearbox/src/factory_job.js:159:100)
    at runTrace (/Users/jbecker/gearbox/src/factory.js:341:27)
    at process.processTicksAndRejections (node:internal/process/task_queues:103:5)
```
