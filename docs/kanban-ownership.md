# Kanban Ownership — Project Orchestrator Pattern

**Principle:** Kirk cleans up Gaia's GitLab once (the ~70 stale issues from `backlog-triage-2026-09-22.md` + `gaia-ambient-runtime-integration-backlog-2026-10-26.md`), then **ownership moves down**.

## Why the orchestrator, not Kirk or the worker agents

| Role | What they'd do wrong |
|------|----------------------|
| Kirk (C-suite Product) managing all boards | Central bottleneck — every task touches Kirk, even though he owns *what* to build, not *how it flows* |
| Worker agents owning Kanban lifecycle | Conflict — two agents close the same issue, labels drift, no single source of `Assignee/Label/Milestone` |

**Winner: Project Orchestrator per project owns the board.** He is the only writer of `create/update/close/move` for that project's issues. Workers *never* write to Kanban directly — they report status back up.

## Flow

```
C-Suite plan (Kirk: priorities + ordering constraints)
    ↓
Project Orchestrator (Gaia/Gearbox/Jira Alt/PLM) — creates issues per subtask
    - title, description, labels (project + skill), acceptance criteria, links
    - assigns sub-agent, sets In Progress
    ↓
Sub-agent receives { issue URL + context paths/files/threads }
    - context_loaded logged (tribble-context-first-rule.md)
    - executes, posts progress as issue *notes* (not edits)
    ↓
Sub-agent completes → marks "ready for QA"
    ↓
Project Orchestrator QA #1 → /loop with fix notes on the issue → C-Suite QA #2 → /loop → Scotty verifies
    ↓
Project Orchestrator moves to Done / closes issue + logs to ledger.jsonl
```

### Issue linkage

- Every delegation carries `issue_url` (GitLab `#iid` or GitHub issue link).
- Sub-agent notes are traceable comments, not status edits.
- Orchestrator is sole mover across columns; ledger entry references `issue_url` for audit.

## Initial scope

- **Kirk:** one-time board cleanup (tag stale, close duplicates, reprioritize remaining — with Scotty-CTO + Worf/Iris inputs per Prod Quad pattern). After that, Kirk scopes *what* goes on the board, not the board mechanics.
- **Each Project Orchestrator:** `create → assign with issue link → track notes → QA-gate → close` for every subtask in its plan.

## Guardrails

- Worf scopes: one writer per board (orchestrator), workers are comment-only, no label/milestone drift.
- No paid subs, no broadened access beyond existing `api/write_repository` + `enmaas-api-key`.
- All transitions logged to `ledger.jsonl` with `issue_url` for cost/quality traceability.
