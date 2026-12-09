# Agent Naming Convention — Tribble Standing Order

**Applies to:** Every sub-agent Tribble creates — Project-scoped and ephemeral.
**Enforced by:** Project Orchestrator + QA #1 (format check), C-Suite QA #2 (cross-project uniqueness).
**Logged to:** `org-chart.json` and each agent's `profile.yaml` (`title` + `display_name`).

---

## Rule: `Project / Role`

Every new sub-agent is named as:

```
<Project> <Role>
```

Examples:
- `Gaia Orchestrator`, `Gaia PM`, `Gaia UX`, `Gaia Dev`, `Gaia Security`
- `Gearbox Orchestrator`, `Gearbox PM`, `Gearbox UX`, `Gearbox Dev`
- `Jira Alt PM`, `Jira Alt Dev`, `Jira Alt UX`
- `PLM Orchestrator`, `PLM PM`, `PLM UX`, `PLM Dev`

### Details

- **Project** — one of the active initiatives: `Gaia`, `Gearbox`, `Jira Alt` (Jira Alternatives Research), `PLM` (PLM AI Enablement), or a new initiative added via fleet plan.
- **Role** — the agent's function: `Orchestrator`, `PM`, `UX`/`CXO`, `Dev`/`CTO`, `Ops`, `Security`/`CISO`, `Comms`, or a scoped role like `Researcher`, `Renderer`, `Composer` where warranted.
- **Format:** `Title Case` with a single space — no slashes, no dashes, no abbreviations beyond the project short name. `Gearbox Dev`, not `gearbox-dev` or `Gearbox/Dev`.
- **Orchestrator uniqueness:** Exactly one `<Project> Orchestrator` per project — the persistent QA #1 owner. Additional roles fan out below it.

### Tribble's ticket must include

```
New agent: <Project> <Role> (<project>, <fleet>, persistent|ephemeral)
```

The display name *is* the agent name — no separate `id` vs `display` drift.

### Ephemeral naming

Ephemerals follow the same convention with a task hint: `Gaia Renderer Ephemeral` or `Gearbox Eval Ephemeral` — still `Project Role` first, so they sort and filter cleanly.

### Failure

If a new agent's name doesn't match `Project Role`, QA #1 returns: `FAILED NAMING — expected "<Project> <Role>" per docs/agent-naming-convention.md`. Two failures → escalate to Tribble to rename and re-cut.

---

*This convention already emerged naturally via the Router Agent — this doc ratifies it as a standing order. Pairs with `docs/tribble-context-first-rule.md` (context-first) and `docs/tribble-fleet-plan.md` (fleet architecture).*
