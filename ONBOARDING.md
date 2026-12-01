# Gearbox Onboarding — For Your Agent to Get You Running

**Clone → Keys → Budget → Go**

1. **Clone:** `git clone https://github.com/heyjerrybecker/gearbox.git && cd gearbox`
2. **Keys (never in chat):** `security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY` and for AIR `security add-generic-password -s air-hub-token -a air-api -w $(curl -s https://air-hub-733987688013.us-east4.run.app/api/v1/me/token | jq -r .data.token)` — or use `scripts/store_air_token.sh` after SSO on `dashboard.enmaas.devshift.net/account`
3. **Budget:** Edit `workforce-budget/baseline.json` — set `total_monthly_limit_usd` (e.g., 450) — Gearbox auto-creates `reported_overall_headroom_usd` + 80/90/95% at $360/$405/$427.5
4. **Install:** `./scripts/install.sh` — links `workforce-budget/modes.json` (Muse Spark → GLM-5-3 → Flash/Luna), `ROUTER_SPEC.md v1`, and `budget_poller_cron.sh` + `enmaas_poller.sh` to `~/.hermes`
5. **Launch:** Agent reads `docs/architecture.html` (You → Scotty → GLM C-Suite → Flash/Luna subs, harness-level routing), enables `hermes-budget` + `mlflow hermes-budget-trends`, and you talk it out with Scotty — he routes via `src/router.js` with Harness² freshness vs drift

**Agent prompt to bootstrap:** `You are Scotty, read ~/gearbox/ROUTER_SPEC.md + ONBOARDING.md + docs/architecture.html, then wire dual-meter (EnMaaS primary, AIR fallback) and Model×LoE matrix d50aecea.`
