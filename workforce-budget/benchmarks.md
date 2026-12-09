# Gearbox Model Benchmark Table

Comprehensive model benchmark + routing reference for the Gearbox workforce-budget harness,
built for the Router Agent so the router works out of the box.

- **Compiled:** 2026-12-01
- **Primary source (published benchmarks + list pricing):** `~/tricorder-repo/.local-docs/enmaas-model-routing-table.md` (compiled 2026-11-17 from live `/v1/models` queries against `api.enmaas.devshift.net` + web research)
- **Live cost/latency bench:** MLflow `hermes-budget-trends` bench run `d50aecea` — **$0.0017 avg cost/task across 12 runs** (baseline arm); `router.js` live routing is the Gearbox arm (per `docs/METRICS.md`)
- **Budget context:** `workforce-budget/baseline.json` — $450/mo total AI budget (user-reported, reset 2026-12-01); EnMaaS $26.15 informational estimate pending

## Caveats — read before routing on these numbers

1. **Pricing** is each vendor's *public list price*, reference only. EnMaaS/RITS enterprise billing may differ — treat as *relative* cost signals, not the Red Hat invoice rate. Re-verify before hard budget math.
2. **Wire endpoints:** `claude-*` IDs are valid only on the Anthropic-wire endpoint (`x-api-key` + `anthropic-version`). `gpt-*` / `gemini-*` IDs are valid only on the OpenAI-wire endpoint (`Authorization: Bearer`). `rits/...` open-weight models are exposed on **both** wires with the same ID string.
3. **`n/p`** in benchmark cells = *not published in the source table*. Absence of a figure is not a low score — never infer one.
4. Source lists Muse Spark AA Index 39 as "trailing DeepSeek" whose own AA Index is 33; figures are quoted as published — verify before hard head-to-heads.
5. Published benchmarks are vendor/third-party figures, **not measured on our harness**. The only locally-measured numbers are the Gearbox live-bench figures below.

## Live Gearbox bench (locally measured cost/latency)

| Metric | Value | Source |
|---|---|---|
| Avg cost per task (baseline arm) | **$0.0017** | MLflow `hermes-budget-trends` bench run `d50aecea`, 12 runs |
| Gearbox arm | `router.js` live routing (Normal/Budget modes) | `docs/METRICS.md` |
| Per-task logging | `cost_usd`, `latency_ms`, `quality_score`, `budget_pct`; params `agent_id`, `mode`, `model`, `provider`, `task_class` | `workforce-budget/harness_spec.json` |
| Dual meter (last verified 2026-11-25) | AIR mtd $550.93 + EnMaaS mtd $28.90 = **$579.83 combined** (savings ratio 0.916) | `harness_spec.json` |
| AIR Hub live probe | HTTP 200, mtd $550.93, today $1.63 — https://air-hub-733987688013.us-east4.run.app `/api/v1/ai/budget` | `baseline.json` |
| Dashboard comparison | baseline vs Gearbox on cost/task, latency p50, headroom to $450 cap ($360/$405/$427.50 triggers) | `docs/METRICS.md` |

**MLflow bench run detail (locally queried 2026-12-01):**
- run `d50aecea504d40189e07409d19ae5eae` (name: `bench-modelxloe-2026-11-30-1322`)
- metric `ops_summary_low_cost` = 4.27e-05
- metric `ops_summary_low_latency` = 1714.0
- metric `ops_summary_medium_cost` = 8.475e-05
- metric `ops_summary_medium_latency` = 1124.0
- metric `pm_triage_low_cost` = 3.42e-05
- metric `pm_triage_low_latency` = 9744.0
- metric `pm_triage_medium_cost` = 8.725e-05
- metric `pm_triage_medium_latency` = 1550.0
- metric `sec_check_low_cost` = 3.5900000000000005e-05
- metric `sec_check_low_latency` = 1498.0
- metric `sec_check_medium_cost` = 8.525e-05
- metric `sec_check_medium_latency` = 1233.0
- param `ops_summary_DeepSeek-V4.1-Flash-1017_low` = `cost0.0001`
- param `ops_summary_DeepSeek-V4.1-Flash-1017_medium` = `cost0.0001`
- param `ops_summary_glm-5-3_low` = `cost0.0003`
- param `ops_summary_gpt-6-luna_low` = `cost0.0000`
- param `pm_triage_DeepSeek-V4.1-Flash-1017_low` = `cost0.0001`
- param `pm_triage_DeepSeek-V4.1-Flash-1017_medium` = `cost0.0001`
- param `pm_triage_glm-5-3_low` = `cost0.0004`
- param `pm_triage_gpt-6-luna_low` = `cost0.0000`
- param `sec_check_DeepSeek-V4.1-Flash-1017_low` = `cost0.0001`
- param `sec_check_DeepSeek-V4.1-Flash-1017_medium` = `cost0.0001`
- param `sec_check_glm-5-3_low` = `cost0.0004`
- param `sec_check_gpt-6-luna_low` = `cost0.0000`

## Master benchmark table (11 models)

| Model | Context | Params | Key Benchmarks | Price $/1M (in/out) | Routing Tier | Notes |
|---|---|---|---|---|---|---|
| `claude-opus-5-5` | 1M | undisclosed | SWE-bench Pro **89.9%**<br>SWE-bench Multilingual **93.9%**<br>AA Intelligence Index **#1/224**<br>GPQA Diamond n/p<br>Terminal-Bench 4.0 n/p<br>OSWorld 2.1 n/p | $4 / $20 | **Flagship (C-suite/planning)** | Cheaper than the Opus 4.8 it replaced; default for Scotty/Iris/CTO-CXO planning tier. Legacy comparator Opus 4.8: SWE-bench Verified 88.6%, GPQA Diamond 93.6%, USAMO 2026 96.7%. |
| `claude-sonnet-5-5` | 1M | undisclosed | Terminal-Bench 4.0 **70.6%** (Sonnet 5: 10.3%)<br>SWE-bench Pro **81.3%**<br>OSWorld 2.1 **83.9%**<br>GPQA Diamond n/p<br>AA Intelligence Index n/p | $2 / $10 | **Mid-tier default** | Huge generational leap — use for most coding/agentic tasks before escalating to Opus. |
| `claude-haiku-5-5` | 1M | undisclosed | Terminal-Bench 4.0 **39.2%**<br>SWE-bench Pro **64.8%**<br>OSWorld 2.1 **72.4%**<br>GPQA Diamond n/p<br>AA Intelligence Index n/p<br>SWE-bench Multilingual n/p | $0.10/$0.50 (≤100K ctx)<br>$0.50/$2.50 (>100K) | **Cheap/fast execution tier** | Cheapest capable Claude model — good default for sub-agent execution. |
| `gpt-6.1-sol` | ~1.05M | undisclosed | Agentic/coding evals **~1pt off `gpt-6-astra`** at 1/5 price<br>SWE-bench Pro n/p<br>Terminal-Bench n/p<br>GPQA Diamond n/p<br>OSWorld n/p<br>AA Index n/p | $2 / $10 | **Strong coding/agentic default** | Best price-to-capability tier currently available; supersedes `gpt-6-sol` (DeepSWE v1.1 68.8%; beats Opus 5 at 9% of its cost on AutomationBench). |
| `gpt-6-luna` | ~1.05M | undisclosed | AA Coding Agent Index **~2pts below `gpt-5.6-luna`**<br>SWE-bench n/p<br>Terminal-Bench n/p<br>GPQA Diamond n/p<br>OSWorld n/p | $0.10 / $0.50 | **Cheapest credible tier** | High-volume, low-latency, cost-sensitive tasks; good enough, very cheap — not a quality leader. |
| `gpt-5.3-codex` | 400K | undisclosed | SWE-Bench Pro **56.8%**<br>Terminal-Bench 2.0 **77.3%** (launch-era high)<br>SWE-Lancer IC Diamond **81.4%**<br>GPQA Diamond n/p<br>OSWorld n/p | $1.75 / $14 (cache read $0.175) | **Codex CLI / terminal-heavy coding** | Cheaper than `gpt-6.1-sol` with excellent terminal-bench; fewer output tokens per task. Comparator gpt-5.2: TB 2.0 62.2%, SWE-Lancer 74.6%. |
| `gemini-3.1-pro-preview` | 1.05M in / 65K out | undisclosed | GPQA Diamond **94.3%**<br>SWE-Bench Verified **80.6%**<br>ARC-AGI-2 **77.1%** (2× prior gen)<br>Terminal-Bench n/p<br>OSWorld n/p<br>AA Index n/p | $2.00 / $12.00 (≤200K prompt) | **Escalation target (uncertain/high-risk)** | Requires Preview Release Channel enabled in Vertex; global-endpoint only. |
| `gemini-3.8-flash` | 1.05M in / 65K out | undisclosed | Terminal-bench 2.1 **89.4%**<br>DeepSWE v1.1 **73.7%**<br>OSWorld-2.0 **59.0%**<br>HLE-Verified **54.9%**<br>GPQA Diamond n/p<br>SWE-bench Pro n/p | $0.75 / $3.75 | **Default Flash-tier pick** | Big jump over 3.7 on computer-use/terminal-agentic; most current recommended Flash model. 3.7 comparator: DeepSWE 65.3%, TB 2.1 85.8%, #1/186 output speed 340.1 tok/s. |
| `rits/zai-org/glm-5-3` | 1M (128K max out) | 753B total / 40B active (MoE), text-only | SWE-bench Verified **95.4%**<br>GPQA Diamond **90.9%**<br>Terminal-Bench 2.1 **88.2**<br>SWE-bench Pro n/p<br>OSWorld n/p<br>AA Intelligence Index n/p | ~$1.20 / $4.00 (cached in ~$0.12) | **Best default for hard coding/agentic tasks** | Strongest all-around text/coding/agentic RITS model — worth the premium for complex reasoning. Bespoke (non-MIT) license; MIT "GLM-5.3-Flash" sibling may exist separately. Batch-budget model for scotty-cto/worf/root(Iris) on 2026-11-30. |
| `rits/deepseek-ai/DeepSeek-V4.1-Flash-1017` | 1M in / 384K out | 763B total (552B + 196B sparse memory) / 8B (prefill), 16B (decode) active | Terminal-Bench 2.1 **90.6**<br>NL2Repo-Bench **64.0**<br>AA Intelligence Index **33**<br>SWE-bench n/p<br>GPQA Diamond n/p<br>OSWorld n/p | ~$0.22–0.30 / $0.66–1.20 (reasoning-effort tunable) | **Best cost/throughput for high-volume sub-agent work** | Retired from routing 2026-12-09 ahead of the EnMaaS sunset (no published date as of 2026-12-09; wire-drop date auto-captured to sunset-log.jsonl). GLM-5-3 is the verified replacement (M3.3 suite 10/10, ROUTER_SPEC.md sunset addendum). Specialist, not general reasoner (low AA Index despite strong task scores). Historical: approved Router Agent budget switch 2026-11-30; ~7× cheaper than Sol. |
| `rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4` | 1M | 816B / 42B active (MoE), NVFP4 quantized, natively multimodal (text/image/video/audio in) | AA Intelligence Index **39** (trails GLM-5.3 & DeepSeek on same index)<br>SWE-bench n/p<br>Terminal-Bench n/p<br>GPQA Diamond n/p<br>OSWorld n/p<br>Multimodal evals n/p | ~$1.25 / $4.25 (uniform across hosts) | **Only multimodal option of the RITS three** | Reserved for multimodal-input tasks (image/video/audio). NVFP4 trades accuracy for 1/3 memory footprint; Meta "Muse Model License" has non-commercial-style restrictions. **Pinned for Scotty Orchestrator — Jerry's explicit rule, never switch.** |

## Illustrative list-price cost per task (10K tokens in / 2K out)

Simple arithmetic from list prices — *not* actual billing; use only as relative cost signal against the $0.0017 live-bench baseline.

| Model | Est. cost/task (list price) | vs live bench baseline ($0.0017) |
|---|---|---|
| `claude-opus-5-5` | $0.080 | ~47× |
| `claude-sonnet-5-5` | $0.040 | ~24× |
| `claude-haiku-5-5` (≤100K ctx) | $0.002 | ~1.2× |
| `claude-haiku-5-5` (>100K ctx) | $0.010 | ~6× |
| `gpt-6.1-sol` | $0.040 | ~24× |
| `gpt-6-luna` | $0.002 | ~1.2× |
| `gpt-5.3-codex` | $0.0455 | ~27× |
| `gemini-3.1-pro-preview` | $0.044 | ~26× |
| `gemini-3.8-flash` | $0.015 | ~9× |
| `rits/zai-org/glm-5-3` | $0.020 | ~12× |
| `rits/deepseek-ai/DeepSeek-V4.1-Flash-1017` | $0.0035–0.0054 | ~2–3× |
| `rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4` | $0.021 | ~12× |

## Benchmark suite legend

Figures in parentheses are legacy/adjacent models kept for context (superseded — do not route).

| Suite | Measures | Published figures in this table |
|---|---|---|
| AA Intelligence Index | Aggregate intelligence ranking (rank of N models) | Opus 5.5 **#1/224**; DeepSeek Flash **33**; Muse Spark **39**; (Gemini 3.6 Flash 50) |
| AA Coding Agent Index | Coding-agent capability | gpt-6-luna **~2pts below gpt-5.6-luna** |
| SWE-bench Pro | Harder real-world software engineering | Opus 5.5 **89.9**; Sonnet 5.5 **81.3**; Haiku 5.5 **64.8**; 5.3-codex **56.8**; (Sonnet 5 63.2; Gemini 3.6 Flash 58.7) |
| SWE-bench Verified | Verified software-engineering fixes | GLM-5.3 **95.4**; Gemini 3.1 Pro **80.6**; (Opus 4.8 88.6; Opus 4.6 80.84; Sonnet 4.6 79.6) |
| SWE-bench Multilingual | Multilingual software engineering | Opus 5.5 **93.9** |
| Terminal-Bench 4.0 | Terminal/agentic tasks (current gen) | Sonnet 5.5 **70.6**; Haiku 5.5 **39.2** |
| Terminal-Bench 2.1 | Terminal/agentic tasks (prior gen) | Gemini 3.8 Flash **89.4**; DeepSeek Flash **90.6**; GLM-5.3 **88.2**; (3.7 Flash 85.8) |
| Terminal-Bench 2.0 | Terminal/agentic tasks (launch-era) | 5.3-codex **77.3**; (gpt-5.2 62.2) |
| OSWorld 2.1 / 2.0 | Computer-use GUI agents | Sonnet 5.5 **83.9** (2.1); Haiku 5.5 **72.4** (2.1); Gemini 3.8 Flash **59.0** (2.0) |
| GPQA Diamond | Graduate-level science QA | Gemini 3.1 Pro **94.3**; GLM-5.3 **90.9**; (Opus 4.8 93.6) |
| ARC-AGI-2 / 3 | Abstract reasoning | Gemini 3.1 Pro **77.1** (AGI-2); (gpt-6-astra 99.9 AGI-3) |
| HLE / HLE-Verified | Humanity's Last Exam | Gemini 3.8 Flash **54.9** (Verified) |
| DeepSWE v1.1 | Agentic SWE at scale | Gemini 3.8 Flash **73.7**; (3.7 Flash 65.3; gpt-6-sol 68.8) |
| SWE-Lancer IC Diamond | Real freelance SWE tasks | 5.3-codex **81.4**; (gpt-5.2 74.6) |
| NL2Repo-Bench | Natural-language → repository tasks | DeepSeek Flash **64.0** |
| FrontierMath Tier 4 / USAMO 2026 / AutomationBench | Math / olympiad / automation | (gpt-6-astra FrontierMath 97.6; Opus 4.8 USAMO 96.7; gpt-6-sol AutomationBench vs Opus 5) |

## Routing policy quick-reference (Laya)

| Task signal | Route to |
|---|---|
| High-volume, low-complexity (classification, extraction, triage) | `claude-haiku-5-5`, `gpt-6-luna`, `rits/zai-org/glm-5-3` |
| Everyday coding/agentic sub-agent execution | `claude-sonnet-5-5`, `gpt-6.1-sol`, `gemini-3.8-flash`, `rits/zai-org/glm-5-3` |
| Terminal/CLI-heavy coding specifically | `gpt-5.3-codex` |
| Multimodal input required (image/video/audio) | `rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4` or `gemini-3.8-flash` |
| C-suite planning / high-stakes reasoning / `prediction_set` uncertain | `claude-opus-5-5`, `gemini-3.1-pro-preview` (or `gpt-6-astra` last resort — priciest, outside covered set) |
| Long-context document/codebase analysis | `rits/deepseek-ai/DeepSeek-V4.1-Flash-1017` (cheap) or `gemini-3.1-pro-preview` (highest accuracy) |

## Tier ladders

- **Claude:** Opus 5.5 (flagship, $4/$20) → Sonnet 5.5 (workhorse, $2/$10) → Haiku 5.5 (cheap/fast, $0.10/$0.50 ≤100K). All 5.5-gen models dominate their 4.x/5.0 predecessors at equal or lower price.
- **OpenAI named tiers:** Astra (frontier, priciest) → Sol (best price/capability agentic coding) → Terra (balanced everyday/vision) → Luna (cheapest, high-volume). `gpt-5.3-codex` is a standalone CLI specialist kept for terminal-heavy work.
- **Gemini:** 3.8 Flash = default cost/speed workhorse; 3.1 Pro Preview = escalation tier (~2.7–3× input, ~1.6–3× output cost).
- **RITS open-weight:** DeepSeek Flash cheapest/fastest (high-volume, long-context) → GLM-5.3 strongest all-around text/coding/agentic → Muse Spark multimodal-input only.

## Exclusions — do not route

- `codex-auto-review` — Codex background safety/reviewer agent, **not a routable task model** (free since 2026-10-06; 99% approval accuracy, ~200× fewer human interrupts).
- `gpt-6-terra` — confirmed **does not exist**; `gpt-6.1-terra` fills that slot ($1/$5, everyday drafting).
- Legacy IDs (Claude 4.x/5.0, GPT 5.x/6.0, Gemini 3.6/3.7) — superseded at equal or higher price; pinned-compatibility only.

## Gearbox budget/mode context

- Total AI budget **$450/mo** (down from $600; reset 2026-12-01), user-reported; AIR Hub verified basis. Offer thresholds 80/90/95%; ceiling action: stop admitting new chargeable work.
- Dual meter (EnMaaS + AIR) per `harness_spec.json`; MLflow experiment `hermes-budget-trends` logs every routed task for trend learning.
- 2026-11-30 batch budget mode (reverted 2026-12-01): root(Iris)=glm-5-3, picard=DeepSeek, obrien=DeepSeek, worf=glm-5-3, uhura=DeepSeek, tribble=DeepSeek, scotty-cto=glm-5-3, data=DeepSeek; `scotty` pinned to Muse-Spark-Open (excluded from all swaps per Jerry).

Routing modes (from `workforce-budget/modes.json`, updated 2026-12-09 — DeepSeek sunset swap):

```json
{
  "schema_version": 1,
  "description": "Normal vs Budget routing. Scotty exempt (pinned). Budget mode triggers at 80/90/95% via Router Agent recommendations.",
  "normal": {
    "_note": "Higher capability defaults - using your selector's 6.1 Sol family",
    "default (Iris CXO)": "rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4 via enmaas-chat (multimodal, medium LoE — UX needs vision + critique; Router Agent can dial to Opus/Fable/Astra)",
    "picard (Kirk - Product Manager)": "gpt-6.1-sol via enmaas-responses",
    "obrien (O'Brien Scrum)": "gpt-6-luna via enmaas-responses",
    "worf (CISO)": "gpt-6.1-sol via enmaas-responses",
    "uhura (Comms)": "gpt-6-luna via enmaas-responses",
    "scotty-cto (CTO)": "gpt-6.1-sol via enmaas-responses",
    "tribble (Roster)": "gpt-6-luna via enmaas-responses",
    "data (Router Agent Continuous Improvement)": "gpt-6-luna via enmaas-responses - will poll AIR Hub"
  },
  "budget": {
    "_note": "Router Agent proposes these at 80/90/95%, revert on month reset",
    "default (Iris CXO)": "rits/zai-org/glm-5-3 via enmaas-chat",
    "picard (Kirk)": "rits/zai-org/glm-5-3 via enmaas-chat",
    "obrien (O'Brien)": "rits/zai-org/glm-5-3 via enmaas-chat",
    "worf (CISO)": "rits/zai-org/glm-5-3 via enmaas-chat",
    "uhura": "rits/zai-org/glm-5-3 via enmaas-chat",
    "scotty-cto": "rits/zai-org/glm-5-3 via enmaas-chat",
    "tribble": "rits/zai-org/glm-5-3 via enmaas-chat",
    "data (Router Agent)": "rits/zai-org/glm-5-3 via enmaas-chat (for cheap metering)"
  }
}
```

