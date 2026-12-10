# Gearbox Onboarding — One Prompt, Then Magic

**Register → Clone → Enter. You answer exactly one question.**

1. **Register with EnMaaS (required before activation):** if you are not registered with EnMaaS yet, start at **https://harness-configs-b6ab21.pages.redhat.com/** — it links the Atlas onboarding flow that issues your key (corporate VPN required) and carries tested client configs for Claude Code, Pi, Codex, ChatGPT desktop, OpenCode, and Goose. The installer will not activate Gearbox without it; nothing else is offered.

2. **Clone:** `git clone https://github.com/heyjerrybecker/gearbox.git && cd gearbox`

3. **One key (EnMaaS only, never in chat):** `security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY` — the only credential you provide. AIR needs no key at install; the budget poller cron fetches AIR spend on its 12-minute schedule. (If your AIR hub later asks for a token: `scripts/store_air_token.sh`.)

4. **Enter:** `./scripts/install.sh` — budget defaults to **$300** (80/90/95% thresholds auto-derived: $240/$270/$285); pass `--budget 450` to override. Also link Context Engine (optional): add `--with-context`. The installer asks exactly **one** question:

   ```
   Main Orchestrator name? [Scotty] >
   ```

   Hit enter for **Scotty**. Everyone else keeps the skill defaults — no prompts:

   | Role | Default | Profile ID |
   |------|---------|------------|
   | Main Orchestrator | Scotty | `scotty` |
   | Router | Router Agent | `data` |
   | Bot Spawner | Tribble | `tribble` |
   | CXO | Iris | `default` |
   | CTO | Scotty-CTO | `scotty-cto` |
   | PM (Product + Project) | Kirk | `picard` |
   | Security | Worf | `worf` |
   | Ops | O'Brien | `obrien` |
   | Comms | Uhura | `uhura` |

   Want different names later? `hermes profile rename <old> <new>` — profile IDs never change, so routing, guards, and modes keep working.

## What happens automatically after the question

`src/onboarding.js` runs the magic (Node ≥ 18, zero dependencies, $0 in LLM spend):

1. **Harness auto-detected** — Hermes Agent, Claude Code, Pi, Codex, ChatGPT desktop, OpenCode, or Goose, from your environment and process chain. It only asks a fallback question if the evidence is genuinely ambiguous; `--harness <id>` pins it.
2. **EnMaaS gate verified** before any write (presence-only; the key value is never read).
3. **Fleet spawned, chain of command intact:** your Main Orchestrator creates the Bot Spawner (Tribble), and Tribble provisions every other agent — each agent's SOUL carries full **Direction**, a **Workflow Protocol** (delegation chain, QA gates, escalation rules), and a **Learning Loop** (ledger → MLflow → routing feedback). Hermes hosts get real profiles (missing ones created via `hermes profile create`; existing ones **reused, never overwritten** — pass `--refresh-souls` to re-render). Other harnesses get a fleet pack at `~/.gearbox/fleet/<harness>/` with import notes (live per-host wiring stays a Worf-gated phase — see `hosts/README.md`).
4. **Model availability × industry benchmarks:** live EnMaaS catalog is checked (`scripts/catalog_refresh.py`), published benchmark figures are pulled from `workforce-budget/benchmarks.md`, and both land in the Router Agent's reference table — `~/.hermes/workforce-budget/router-reference-table.json` — with per-task-class model/LoE/skills picks, pricing caveats attached. No network available? The table is built from the published benchmarks alone and labeled honestly (`availability: published`).
5. **Skills library reviewed:** your personal skills library for the detected harness (live Compass snapshot, or the local walk as fallback) is mapped into `~/.hermes/workforce-budget/skills-activation-map.json` — task class → skills for routing.
6. **End-to-end self-test:** 7 checks — souls on disk, name propagation, gate, table, map, router routes every task class through the reference tier, and `gearbox.route` answers over the cross-harness MCP CLI. Anything red fails the install loudly.
7. **"You're live!"** — a warm summary of the team, the work flow (delegate → Orchestrator → Router → team → result), and "just sit back and delegate."
   - **Staged ≠ verified (Kendall's honesty fix, PR #2):** on non-Hermes hosts this onboarding *stages* the fleet — soul files + wiring, not runtime proof. To prove the harness's robot arms + QA conveyor live: `node src/factory.js trace --harness <id>` (worker → machine gate → independent review → revision → shared ledger). `node src/factory.js status` shows what is proven per harness; `hosts/README.md` is the map.

And the Router reads it all: `src/router.js` tiers picks **live catalog → router-reference-table.json → static matrix**, and falls back to the activation map for skills when the snapshot is unusable.

## Optional: Context Engine linking (`--with-context`)

One flag, no manual wiring. Gearbox **detects** Context Engine — it never owns it (separate repos by decision; CE lives at [github.com/heyjerrybecker/context-engine](https://github.com/heyjerrybecker/context-engine), runtime at `~/.context-engine`):

- **CE detected** (`~/.context-engine/mcp_server.py` + `config.yaml`): the `context-engine` MCP server is **auto-wired** into every Hermes fleet profile's `config.yaml` — idempotent, existing entries untouched, re-runs report what was already wired. Non-Hermes harnesses get the exact wiring (`claude mcp add … / codex mcp add … / opencode mcp add … / goose extension / pi honest note`) written into the fleet pack as `context-engine.md` — staged hosts are never edited behind your back.
- **CE missing:** the one-liner is printed —
  `git clone https://github.com/heyjerrybecker/context-engine.git ~/context-engine && cd ~/context-engine && python3 setup.py`
  — and in a terminal install you're asked whether to run it right there (CE's own setup prompts pass through). Non-interactive runs print it and continue; nothing is silently cloned.
- **Honest edges, stated loudly at install:** a consented setup that fails turns the step red; a setup that succeeds but leaves no `mcp_server.py` in `~/.context-engine` (the repo does not ship the bridge — it lives in the runtime dir) is reported as `clone-ran-bridge-missing` with the gap named, never faked as wired. A one-off best-effort probe notes whether the CE server answers at `127.0.0.1:8850` — informational only, the wiring is unaffected.

## Go

Tell your agent: **Read `~/gearbox/ONBOARDING.md` + `ROUTER_SPEC.md` + `docs/architecture.html`** (You → Muse Spark → GLM C-Suite → GLM/Luna subs, harness-level routing), enable `hermes-budget` + `mlflow hermes-budget-trends`, and talk it out with your Main Orchestrator — it routes via `src/router.js` with Harness² freshness vs drift.

## Model Catalog (live)

Gearbox now uses **`enmaas-anthropic`** — a dynamic provider backed by EnMaaS native Messages API. No hardcoded model list: `hermes model` always shows the live catalog (every claude-haiku/sonnet/opus 4.5→5.5 + open-weights). To switch in any agent: `/model enmaas-anthropic:claude-opus-5-5` — your low-cost defaults stay untouched.

**Per-profile secrets:** On install, Gearbox copies the EnMaaS key into each `profiles/<name>/.env` (Hermes isolates per-profile). Same key, nine copies — keep them 600 and out of git.
