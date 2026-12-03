---
name: compass-skills
description: Use when Compass skills might improve a task — let #2 check relevance before delegating.
---

When you receive a task, use the Compass skills snapshot to pick relevant skills — but **remember you must check the actual skill docs for instructions**. Catalog hits are only a signal, not installation.

## What #2 needs to check each time

1. **Read the catalog snapshots.** Start with `~/.hermes/workforce-budget/live-skills.json` (from Compass `search/query?term=skill`, 0600) for the skills catalog, and `~/.hermes/workforce-budget/live-catalog.json` for model prices. If a snapshot is missing or says `degraded: true`, log it and continue — don't block, don't pretend the skill catalog is empty.
2. **See if a skill could help.** Match what the user asked for against skill names, paths, and `tags` (for example: a lifecycle or sourcing question → look for `plm`; enriching an internal record → `mcp`/`cmdb`). Prefer skills that list the kind of work in their description over pure keyword overlap.
3. **Follow the skill, don't invent it.** A catalog entry alone doesn't put the skill on your machine. Open its source `SKILL.md` and README at its `path`, and follow what *the skill* says to do (dependencies, setup, client command). Compass doesn't install skills for you, and a catalog hit doesn't mean every agent can use it.
4. **Pick the package together.** Skill + model + effort level travel as one — a thorough skill can let you use a cheaper model (for instance, deep reasoning only when the skill needs it), a lighter skill needs less setup. Note the `skills_checked`, which ones you chose, and why, in `~/.hermes/workforce-budget/ledger.jsonl` next to the cost and time. Let #2 use that history to learn what actually saved money versus what just looked relevant.

## Quick reads

```bash
# List available skills (top relevance first)
cat ~/.hermes/workforce-budget/live-skills.json | jq '.skills[:15] | .[] | "\(.name) [\(.tags|join(","))] \(.path)"'

# Show the AI Hub skills doc excerpt
cat ~/.hermes/workforce-budget/live-skills.json | jq -r '.skills[] | select(.tags[] == "ai-hub-skills") | .text_excerpt' | head -n 20

# Prices alongside skills (model count + source/health summary)
cat ~/.hermes/workforce-budget/live-catalog.json | jq '{models: (.models | length), sources, health}'
```

## Before you claim a skill worked

- Did the `SKILL.md` source actually load?
- Did you follow its install/use steps instead of guessing?
- Did you record `skills_checked`, `skills_used`, and the outcome in the ledger?
