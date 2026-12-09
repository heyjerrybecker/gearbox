---
name: compass-skills
description: Use when Compass skills might improve a task — let Router Agent check relevance before delegating.
---

When you receive a task, use the Compass skills snapshot to pick relevant skills — but **remember you must check the actual skill docs for instructions**. Catalog hits are only a signal, not installation.

## Where the snapshot comes from (live MCP, 2026-12-07)

`~/.hermes/workforce-budget/live-skills.json` is written by
`python3 gearbox/scripts/compass_skills_snapshot.py`, which queries the
**Compass MCP server** live:

- Endpoint: `https://compass.redhat.com/api/mcp-actions/v1/core` (Streamable HTTP, JSON-RPC 2.0)
- Auth: `Authorization: Bearer <key>` — key from `COMPASS_API_KEY` or the macOS keychain (`compass-api-key` / `jerry`). Never printed, never logged, never written.
- `query-catalog-entities {kind: AiResource}` → the skills catalog. Compass represents skills as AiResource entities with `spec.type: skill` (93 live at last refresh); each entry carries a `source_url` pointing at its SKILL.md.
- `search-ess-requirements` → compliance metadata supplement.
- Tool drift vs the 2026-12-07 pasted doc (48 tools): the live server (v0.2.2, 52 tools) **removed** `search` and `list-soundcheck-info`. Live successors: `compass-knowledge-base` (entity/context discovery — call it first for user-message discovery) and `search-ess-requirements` (ESS compliance). The snapshot records the mapping in `source.tool_drift`.
- For live ad-hoc queries at runtime use the same MCP tools directly (`compass-knowledge-base` for discovery, `query-catalog-entities` for catalog predicates, `search-confluence` + `get-confluence-pages` for wiki docs).
- OAuth is the server's recommended auth but needs an interactive browser login; adopting it is a Jerry + security-gate decision. Until then the API key stays the only auth path.
- Output is 0600 and deterministic; a degraded run (no key / MCP error / empty catalog) never overwrites a healthy snapshot (`--force` to override) and exits non-zero.

## What the Router Agent needs to check each time

1. **Read the catalog snapshots.** Start with `~/.hermes/workforce-budget/live-skills.json` (Compass MCP skills catalog, 0600) for skills, and `~/.hermes/workforce-budget/live-catalog.json` for model prices. If a snapshot is missing or says `degraded: true`, log it and continue — don't block, don't pretend the skill catalog is empty. Refresh with the script above if the data is stale.
2. **See if a skill could help.** Match what the user asked for against skill `name`, `title`, `tags`, and `text_excerpt` (tags include namespace like `plm`/`ai5-marketplace`, lifecycle like `lifecycle:alpha`, categories like `security`/`monitoring`, and `mcp`/`ai-hub-skills` hints). Prefer skills whose description names the kind of work over pure keyword overlap.
3. **Follow the skill, don't invent it.** A catalog entry alone doesn't put the skill on your machine. Open the entry's `source_url` (its SKILL.md in the source repo) and README, and follow what *the skill* says to do (dependencies, setup, client command). Compass doesn't install skills for you, and a catalog hit doesn't mean every agent can use it — check `spec.agents` compatibility claims when present, and treat them as claims.
4. **Pick the package together.** Skill + model + effort level travel as one — a thorough skill can let you use a cheaper model, a lighter skill needs less setup. Routes that drive live Compass MCP calls are floored at `GLM-5-3:low` (task class `compass_lookup`, or `compassCalls: true`) — never Luna for live tool-use. Note the `skills_checked`, which ones you chose, and why, in `~/.hermes/workforce-budget/ledger.jsonl` next to the cost and time. Let the Router Agent use that history to learn what actually saved money versus what just looked relevant.

## Quick reads

```bash
# List available skills (top relevance first)
cat ~/.hermes/workforce-budget/live-skills.json | jq '.skills[:15] | .[] | "\(.name) [\(.tags|join(","))] \(.path)"'

# Show a skill's source SKILL.md URL + lifecycle
cat ~/.hermes/workforce-budget/live-skills.json | jq -r '.skills[] | select(.name=="humanizer") | "\(.source_url) \(.spec.lifecycle)"'

# Snapshot provenance: MCP server version, tools used, doc-drift map
cat ~/.hermes/workforce-budget/live-skills.json | jq '{source, counts}'

# Prices alongside skills (model count + source/health summary)
cat ~/.hermes/workforce-budget/live-catalog.json | jq '{models: (.models | length), sources, health}'
```

## Before you claim a skill worked

- Did the `SKILL.md` source actually load (from `source_url`)?
- Did you follow its install/use steps instead of guessing?
- Did you record `skills_checked`, `skills_used`, and the outcome in the ledger?
