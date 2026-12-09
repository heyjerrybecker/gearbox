# Gearbox — Automated Model + LoE Selection for Hermes

[![Live: GitHub Pages](https://img.shields.io/badge/Live-GitHub%20Pages-0e7490?style=flat-square)](https://heyjerrybecker.github.io/gearbox/)

**🌐 Live experience:** **[heyjerrybecker.github.io/gearbox](https://heyjerrybecker.github.io/gearbox/)** — router × workforce, living org chart, $300 default.

**You → Muse Spark (Scotty) → GLM C-Suite → GLM/Luna subs — with harness-level routing.**

Gearbox is the Harness²-powered router that keeps defaults cheap (Muse Spark / GLM-5-3) and *dials up* to frontier (6.1 Sol / Opus 5.5 via EnMaaS + Anthropic) only when task complexity + budget headroom warrant it ($300 default via `install.sh` — alerts 80/90/95% at $240/$270/$285; `--budget 450` → $360/$405/$427.5). Every delegation logs model, provider, LoE, reason + cost to `~/.gaia/mlflow` (`hermes-budget-trends`) for continuous learning.

- Defaults = cost-efficient, escalation = proof-driven
- Runtime contract lives at harness level, not in agents
- Packaged for any Red Hatter: `hermes-budget` + `modes.json` + MLflow harness
- Cross-platform substrate (2026-12-09): one MCP core + CLI (`src/mcp.js`, contract `gearbox/0.1` in `src/contract.js`) so non-Hermes harnesses — Claude Code, Pi, Codex, ChatGPT desktop, OpenCode, Goose, or any MCP/shell-capable host — can run the same loop; EnMaaS registration gate blocks activation for unregistered Associates (register at https://harness-configs-b6ab21.pages.redhat.com/). See `hosts/README.md`
- **Magic onboarding (2026-12-09):** `./scripts/install.sh` asks ONE question ("Main Orchestrator name? [Scotty]") and does the rest automatically — harness auto-detection, Orchestrator→Bot Spawner→full 9-agent fleet with workflow protocols + learning loops, Router reference table (live EnMaaS availability × industry benchmarks), skills activation map, and an end-to-end self-test before the warm "You're live!" message. See `ONBOARDING.md`

*Built from live AIR Hub + EnMaaS dual-meter ($579.83 combined), Harness² sandbox, and Model×LoE bench ($0.0017 for 12 runs) + GLM sunset verification (M3.3 suite 10/10, 2026-12-09).*

## Measurable Improvement

| KPI | Baseline (frontier defaults) | Gearbox (cost-efficient defaults) | Target |
|-----|------------------------------|-----------------------------------|--------|
| **Cost per task** | ~$0.02+ (Sol/Opus everywhere) | ~$0.003 avg on default routes (GLM:low) — M3.3 10-task suite 2026-12-09 at 13.3% of frontier-baseline cost | **>60% cost reduction** |
| **Latency** | p50 ~4-5s (heavy reasoning) | mean 0.59× frontier baseline (GLM:low defaults; escalation only on complexity≥4) | **>25% faster** |
| **Budget headroom** | Hit 91.8% ($550/$600) — frequent Budget mode | ≥20% monthly headroom vs $300 default cap (alerts 80/90/95% at $240/$270/$285; `--budget 450` → $360/$405/$427.5) — dual-meter AIR+EnMaaS | **Never hit cap** |

Tracked per-class in MLflow `hermes-budget-trends` (`cost_usd`, `latency_ms`, `budget_pct`) — Harness² refines routing as new models roll out.
