# Gearbox Cross-Platform Brief — for C-Suite Planning

**Vision:** One install, four homes. Gearbox's routing + Compass skills + workforce org must work in **Claude CLI, Pi, and ChatGPT Desktop (Chat + Codex)** — not just Hermes.

**Current reality (what we have):**
- Hermes-only: `src/router.js` + `live-catalog.json` (40 models) + `live-skills.json` (748→12 Compass) + `ledger.jsonl`, `enmaas_poller.sh` + `budget_poller_cron.sh` dual-meter ($300 default, $240/$270/$285 thresholds), Tribble bot-factory (reuse→persistent/ephemeral/split) + fleet plan (c924a35) + project orchestrators per initiative (Gaia/Gearbox/Jira Alt/PLM), dual QA (#1 project → Router Agent C-suite → /loop), Router Agent recursive ledger→matrix re-rank.
- Gearbox page `docs/index.html` generalized to Associate (6900dff), live at heyjerrybecker.github.io/gearbox.

**What's missing for cross-platform:**
- Those three clients don't have Hermes's `profiles/*` + `model_map` + `keychain key_cmd` + `HERMES_HOME`. Their extensibility is: Claude CLI (skills/plugins hooks), Pi (extensions/tools), ChatGPT Desktop (Custom GPTs / connectors / Canvas / Codex bridge). Need an adapter layer.

**What the team should produce:**
- A phased, Worf-gated plan at `docs/gearbox-cross-platform-plan.md` covering:
  1. Claude CLI adapter — how router + Compass + ledger + Tribble map to Claude Code's tool/permission model; what persists vs ephemeral; key handling without Hermes keychain.
  2. Pi adapter — same, for Pi's extension system.
  3. ChatGPT Desktop adapter — Chat + Codex (Canvas, Custom GPT actions, file ops, connectors).
  4. Shared contract so one ledger + one catalog + one skill library can serve all four homes (or per-home shims that stay compatible).
  5. Install story per client (what you run / paste / enable), and how "C-suite agents" and "project teams" manifest where there's no persistent bot roster.
  6. Risks: permission spread, key handling, rate limits, UX deltas, what NOT to promise per client.
- Acceptance: each adapter has install→verify→ledger-log loop, $ caps, Worf PASS, no secrets in logs, Scotty-pinned.

**Hand to:** Gearbox Project Orchestrator (create via Tribble if needed) for distribution to working agents with detailed bot instructions (what it is / what it does / key skills), dual QA, Router Agent routing per subtask.

**References:** `docs/tribble-fleet-plan.md`, `docs/gaia-ges-plan.md`, `docs/gaia-ges-brief.md`, `workforce-budget/live-catalog.json`, `live-skills.json`, `ledger.jsonl`, `skills/compass-skills/SKILL.md`, `src/router.js`.
