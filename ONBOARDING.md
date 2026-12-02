# Gearbox Onboarding — For Your Agent to Get You Running

**Clone → Keys → Budget → Go**

1. **Clone:** `git clone https://github.com/heyjerrybecker/gearbox.git && cd gearbox`
2. **Keys (never in chat):** `security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY` and for AIR `security add-generic-password -s air-hub-token -a air-api -w $(curl -s https://air-hub-733987688013.us-east4.run.app/api/v1/me/token | jq -r .data.token)` — or use `scripts/store_air_token.sh` after SSO on `dashboard.enmaas.devshift.net/account`
3. **Budget:** `./scripts/install.sh` will ask `Monthly AI budget? [$300] >` — hit enter for $300 default, or type `450` (like Jerry) to auto-set 80/90/95% thresholds
4. **Personalize:** Install asks `Main CoS orchestrator name? [Scotty] >` then `Other agents? Keep defaults (Iris, Kirk, Worf, O'Brien, etc.) or rename? [keep/rename] >` — skip to keep, or rename later via `hermes profile rename`
5. **Launch:** Agent reads `docs/architecture.html` (You → Muse Spark → GLM C-Suite → Flash/Luna subs, harness-level routing), enables `hermes-budget` + `mlflow hermes-budget-trends`, and you talk it out with your CoS — he routes via `src/router.js` with Harness² freshness vs drift

## Model Catalog (live)
Gearbox now uses **`enmaas-anthropic`** — a dynamic provider backed by EnMaaS native Messages API. No hardcoded model list: `hermes model` always shows the live catalog (every claude-haiku/sonnet/opus 4.5→5.5 + open-weights). To switch in any agent: `/model enmaas-anthropic:claude-opus-5-5` — your low-cost defaults stay untouched.

**Per-profile secrets:** On install, Gearbox copies the EnMaaS key into each `profiles/<name>/.env` (Hermes isolates per-profile). Same key, seven copies — keep them 600 and out of git.
