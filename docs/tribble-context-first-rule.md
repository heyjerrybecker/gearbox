# Tribble — Context-First Rule (Fleet Standing Order)

**Applies to:** Every agent Tribble creates — persistent, project, or ephemeral.
**Enforced by:** Project Orchestrator (checks before assigning work), C-Suite QA #2 (fails if context step is missing).
**Logged to:** `ledger.jsonl` as `context_loaded: [paths/urls]`.

---

## Rule: Context First, Then Work

When Tribble spins up a new agent, that agent's **first action** — before any planning, coding, or output — is to **load its own context**. No work starts without it.

### What "context" means (determined by Tribble at creation)

Tribble's creation ticket must list, for the new agent:

1. **Repos / paths** — e.g., `~/gearbox`, `~/gearbox/docs/gaia-ges-plan.md`, `~/tricorder-repo/gaia/*`, the brief that spawned the work
2. **Files / specs / threads** — e.g., `docs/gaia-ges-brief.md §3-4`, `workforce-budget/live-catalog.json`, the pasted OpenUI thread, the parent plan's acceptance criteria
3. **Ownership context** — which Project Team and Project Orchestrator it belongs to, what fleet/C-Suite it reports into, what QA gates apply

If any of those are missing from the ticket, the new agent **asks the Project Orchestrator** (not Scotty, not the user) for the specific gap — then proceeds once it has the answer.

### Execution shape

```
Tribble creates agent → agent reads context (files/repos/threads) → agent confirms what it understood (one-line summary back to orchestrator) → orchestrator green-lights work → agent executes
```

- Context reads are **logged**: the agent's first ledger line includes `context_loaded` (exact files/URLs it read and a one-line "what I learned" per source).
- If context is large, the agent reads the minimal sufficient set Tribble named, plus any linked refs it cites — not the whole repo. Speed matters, but accuracy matters more.

### Why this rule exists

Lower-level agents win by specializing — but specialization without context produces work that looks right and fails QA. The fleet holds more collective context than any single agent; the only way to use that is for each new agent to **start full** on what it needs to know.

### Fail rule

If an agent's first output shows it skipped or hallucinated context (wrong budget, wrong plan, wrong repo, invented claim), the QA #1/QA #2 loop sends it back with: `FAILED CONTEXT-FIRST — re-read [exact sources] before re-attempting`. Two such failures in one task → escalate to the Project Orchestrator, who asks Tribble to split or re-scope.

---

## For downstream plans

Any downstream plan (e.g., `docs/gaia-ges-plan.md`, `docs/gearbox-cross-platform-plan.md`) that delegates to new agents **must** include per-sub-agent context lists (repos/threads/specs to read first) in its delegation table. Plans that omit this are incomplete and will fail QA #1.

### Tribble's creation ticket template

```
New agent: <name> (<project>, <fleet>, persistent|ephemeral)
Purpose: <one line — what it is, what it does, key skills>
Context to load first:
  - <repo/path or URL> — <why this matters to the task>
  - <file/spec §> — <why>
  - <thread/brief> — <why>
Acceptance: <what done looks like, who QA's it, loop limit>
```

---

*Ratified by Jerry — commit this with the fleet plans. Worf-gatable: QA checks for context_loaded on every sub-agent output.*
