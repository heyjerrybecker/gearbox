# Gearbox Onboarding — For Your Agent to Get You Running

**Register → Clone → 1 Key → Enter. Three steps, one prompt.**

1. **Register with EnMaaS (required before activation):** if you are not registered with EnMaaS yet, start at **https://harness-configs-b6ab21.pages.redhat.com/** — it links the Atlas onboarding flow that issues your key (corporate VPN required) and carries tested client configs for Claude Code, Pi, Codex, ChatGPT desktop, OpenCode, and Goose. The installer checks for your registration and will not activate Gearbox without it.

2. **Clone:** `git clone https://github.com/heyjerrybecker/gearbox.git && cd gearbox`

3. **One key (EnMaaS only, never in chat):** `security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY` — the only credential you provide. AIR needs no key at install; the budget poller cron fetches AIR spend on its 12-minute schedule. (If your AIR hub later asks for a token: `scripts/store_air_token.sh`.)

4. **Enter:** `./scripts/install.sh` — budget defaults to **$300** (80/90/95% thresholds auto-derived: $240/$270/$285); pass `--budget 450` to override (like Jerry). The installer asks exactly one question:

   ```
   Main Orchestrator name? [Scotty] >
   ```

   Hit enter for **Scotty**. Everyone else gets the skill defaults — no prompts:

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

   Not on Hermes Agent? The same repo works from other harnesses (Claude Code, Pi, Codex, ChatGPT desktop, OpenCode, Goose, or any MCP-capable host) — see **`hosts/README.md`**. The registration gate applies there too: `node src/mcp.js gearbox.verify` reports your EnMaaS registration status and the URL to register.

## Go

Tell your agent: **Read `~/gearbox/ONBOARDING.md` + `ROUTER_SPEC.md` + `docs/architecture.html`** (You → Muse Spark → GLM C-Suite → GLM/Luna subs, harness-level routing), enable `hermes-budget` + `mlflow hermes-budget-trends`, and talk it out with your Main Orchestrator — it routes via `src/router.js` with Harness² freshness vs drift.

## Model Catalog (live)

Gearbox now uses **`enmaas-anthropic`** — a dynamic provider backed by EnMaaS native Messages API. No hardcoded model list: `hermes model` always shows the live catalog (every claude-haiku/sonnet/opus 4.5→5.5 + open-weights). To switch in any agent: `/model enmaas-anthropic:claude-opus-5-5` — your low-cost defaults stay untouched.

**Per-profile secrets:** On install, Gearbox copies the EnMaaS key into each `profiles/<name>/.env` (Hermes isolates per-profile). Same key, nine copies — keep them 600 and out of git.
