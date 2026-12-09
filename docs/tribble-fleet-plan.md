# Tribble Fleet Architecture — Project Operating System

**Vision:** Associate prompts Scotty once. Everything else routes, builds, and QA's itself.

```
Jerry ──► Scotty Orchestrator (Muse Spark, pinned)
            ├─► Router Agent ──► model + LoE + Compass Skill per subtask
            │         (recursive: learns from ledger.jsonl cost/latency/quality/skills_used)
            │
            ├─► C-Suite (persistent, fleet owners):
            │     Kirk (PM: Product + Project), Worf (Security), O'Brien (Ops),
            │     Iris (CXO), Uhura (Comms), Scotty-CTO (CTO), Router Agent
            │     └─► Each manages a fleet of sub-agents ACROSS projects by skillset
            │         └─► Final QA gate for work in their domain (domain-specific check)
            │
            └─► Project Team (per initiative, persistent when warranted):
                  Gaia | Gearbox | Jira Alternatives Research | PLM AI Enablement
                  │
                  ├─► Project Orchestrator (per project, persistent)
                  │     - Owns acceptance criteria / outcomes
                  │     - Breaks C-suite plan into subtasks
                  │     - Assigns to working agents
                  │     - QA gate #1: project-level quality before bubbling up
                  │     - /loops with workers until QA passes
                  │
                  ├─► Working Agents (persistent, cross-functional, context-holders)
                  │     - Hold project-specific context (codebase, stakeholders, history)
                  │     - Own a slice of work, can spawn short-lived sub-agents
                  │     - Report back to Project Orchestrator
                  │
                  └─► Short-lived Sub-agents (ephemeral)
                        - One-task workers (e.g., "write test for X", "probe API Y")
                        - No persistent context, torn down after task
```

## Ownership

| Role | Owns | Quality Gate |
|------|------|--------------|
| **You** | Intent, priorities, final human approval | — |
| **Scotty Orchestrator** | Routes intent → C-suite + Router Agent, verifies before apply | Overall |
| **Router Agent** | Right-fit model + LoE + Compass Skill per subtask, recursive learning | Package optimality |
| **Tribble** | Creates/retires bots, decides persistent vs ephemeral, maintains org chart, detects when context outgrows an agent | Org hygiene |
| **C-Suite** | Detailed implementation plan (model/LoE appropriate), domain QA for fleet | Domain QA #2 |
| **Project Orchestrator** | Breaks plan, assigns, QA's work before it leaves the project | Project QA #1 |
| **Working Agents** | Do the work, specialize context | Self + QA loops |

## Flow: One Prompt → Closed Loop

1. **You → Scotty:** "Build X for PLM" (intent + acceptance criteria if you have them)
2. **Scotty → C-Suite + Router Agent in parallel:**
   - C-suite drafts implementation plan (using their own recommended model/LoE — e.g., Scotty-CTO on GLM medium for engineering plans)
   - The Router Agent simultaneously assigns model/LoE/skill package per subtask from live-catalog.json + live-skills.json + model_loe_matrix
3. **C-Suite plan → Project Orchestrator:** learns the plan, breaks into subtasks, assigns to working agents with the packages the Router Agent chose
4. **Working agents execute:** can spawn ephemeral sub-agents for tool-heavy steps; each logs skills_checked/skills_used/cost/latency to ledger.jsonl
5. **QA Loop #1 — Project Orchestrator:** checks against acceptance criteria/outcomes. Fail → back to worker with specific fixes → /loop
6. **QA Loop #2 — C-Suite:** fleet owner does domain check (e.g., Worf for security, Scotty-CTO for tech soundness). Fail → back to worker with specifics → /loop
7. **Bubbles to Scotty:** verified artifact + test results + ledger entry → you

## Tribble's Rules (Persistent vs Ephemeral)

**Create persistent when:**
- Holds project-specific context that pays off across ≥3 tasks (e.g., `gaia-plm-bridge`, `gearbox-router`, `jira-alt-researcher`)
- Owns a bounded domain that recurs (e.g., "PLM compliance doc generation")
- Accumulates state worth keeping (file history, stakeholder map, benchmark results)

**Keep ephemeral when:**
- One-shot tool use (probe an API, generate a fixture, run a benchmark)
- No cross-task context worth retaining
- Child of a working agent, not a fleet member

**Split when context outgrows an agent:**
- Signal: context window pressure, mixed responsibilities (e.g., one agent does both "research Jira alternatives" and "write PLM compliance docs")
- Action: Tribble forks into two focused agents, copies relevant history, updates org chart, retires the overloaded name if needed
- Ledger tracks: original → forked agents + reason

## Router Agent's Recursive Loop

```
ledger.jsonl (cost/latency/quality/skills_used)
    ↓ nightly
model_loe_matrix re-rank (cheapest-that-passes per task class)
    ↓
skill relevance re-rank (which Compass skills actually saved cost/improved quality)
    ↓
next task's package improves
```

Every task becomes a training point. No manual re-tuning.

## Context Strategy

- **Lower agents specialize:** a `gearbox-router` agent knows router.js + 40-model catalog + 12 Compass skills cold; a `plm-compliance` agent knows PLM lifecycle docs. Neither needs the other's context.
- **Upper agents generalize:** C-suite holds cross-project patterns; Scotty holds cross-fleet routing.
- **More agents = more collective context** without any single agent hitting context limits.

## Current Projects → Teams

| Project | Orchestrator (new, persistent) | Example Working Agents |
|---------|-------------------------------|------------------------|
| **Gaia** | `gaia-orchestrator` | `gaia-scanner`, `gaia-signal-bus`, `gaia-pattern-council` |
| **Gearbox** | `gearbox-orchestrator` | `gearbox-router`, `gearbox-catalog-refresh`, `gearbox-model-apply` |
| **Jira Alternatives Research** | `jira-alt-orchestrator` | `jira-alt-researcher`, `jira-alt-comparison-engine` |
| **PLM AI Enablement** | `plm-orchestrator` | `plm-triage`, `plm-compliance`, `plm-cmdb-enrichment` |

Each team: cross-functional as needed (e.g., PLM team includes a Worf-aligned security check for data handling, an Iris-aligned UX check for docs).

## Phased Build Plan (bounded, Worf-gated, to hand to Router Agent)

**Phase 1 — Org Chart Schema (Tribble + O'Brien)**
- Define `workforce-budget/org-chart.json` (persistent agents, project teams, fleets, lifecycle: persistent/ephemeral)
- Tribble writes the spec, O'Brien validates persistence vs ephemeral tracking. Worf PASS. Tests: schema + example chart for 4 projects.

**Phase 2 — Tribble Bot-Factory v2 (Tribble + Scotty-CTO)**
- Extend `src/bot_factory.js`: getOrCreateBot(domain, task, context) → persistent vs ephemeral decision, detailed instructions per bot, cross-project fleet registration, split logic. Worf PASS. Tests: reuse before create, persistent promotion, split trigger.

**Phase 3 — Project Orchestrator Pattern (Scotty-CTO + Tribble)**
- New template: per-project orchestrator profile (acceptance criteria, QA checklist, delegation to working agents, /loop). Wire for all 4 projects. Worf PASS.

**Phase 4 — Dual QA Loop (All C-Suite + Project Orchestrators)**
- QA #1 (project orchestrator) → QA #2 (C-suite domain) → /loop with specific fixes until both PASS. Log QA cycles to ledger. Worf PASS.

**Phase 5 — Router Agent Recursive Learning (Router Agent + Scotty-CTO)**
- Nightly re-rank of model_loe_matrix and skill relevance from ledger. Update live catalog consumers. Worf PASS.

**Phase 6 — Context Partitioning Review (Tribble + Router Agent)**
- Audit context per agent, propose splits where overloaded, measure collective context gains.

Each phase: $ cap, one level deep delegation, max 2 concurrent, Worf PASS before commit, ledger logged, Scotty pinned excluded.

## Acceptance Criteria (Whole System)

- Associate prompts once → C-suite plans → Project orchestrator assigns → Workers execute → Dual QA loops → Verified artifact back to Jerry, with ledger entry.
- Router Agent's packages visibly improve over 10+ tasks (cost down or quality up vs baseline).
- Tribble's org chart is accurate, persistent agents hold project context, ephemeral agents leave no cruft.
- No secrets in logs, every config change via draft card + human tap for ups, Scotty never auto-targeted.
