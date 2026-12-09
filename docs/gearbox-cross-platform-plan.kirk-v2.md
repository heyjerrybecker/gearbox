# Gearbox Cross-Platform Plan (Kirk v2)

**Author:** Kirk (PM) · **Input:** `docs/gearbox-cross-platform-brief.md`
**Status:** DRAFT — not committed, not handed off.
**Relationship to `docs/gearbox-cross-platform-plan.md`:** that file (untracked, "Kirk v1") appeared at 06:53 while I was researching. I did not overwrite it. v2 differs on four points, all in §2 and §4: (1) v1's per-client shims become one shared MCP core; (2) v1's "pre-call cap refusal in every home" is not achievable for host-model spend; (3) v1's "exact" ledger reconciliation is not achievable where ledger writes depend on the model; (4) v1 cites Custom GPTs, which I could not verify as the current extension path. Choose or merge (**D0**).
**Routing package:** Router Agent's model/LoE package was not received. Caps and sizes are my proposals.

**Evidence labels:** **[V]** verified by me this session · **[R]** read in a source, not tested · **[A]** assumption/recommendation · **[?]** unknown

---

## §1 Product statement
Gearbox's value — live-catalog model routing, the Compass skill library, one spend ledger, Tribble workforce discipline — becomes a **core + contract**, reached from each host through that host's native extension point. Non-goal: feature parity. Each host gets the subset it can honestly honor, and §7 lists what we do not promise.

## §2 What I verified, and what it changes

**Local machine [V]:** Claude Code 2.1.326 installed, `~/.claude` exists. `ChatGPT.app` and `Claude.app` in `/Applications`, `~/.codex` exists, but **`codex` CLI is not on PATH and `pi` is not installed** (no `~/.pi`). Node v26.

**Router [V]:** `src/router.js` is a host-agnostic Node module; its only environment dependency is a budget directory (default `~/.hermes/workforce-budget`, override `GEARBOX_BUDGET_DIR`). I ran `routeTask` on three task classes against the live snapshot; it returned `{model, provider, loe, skills_used, reason}` and escalated `ops_summary` (complexity 4, headroom 50%) to `gpt-6.1-sol`/medium. `tests/router.test.js`: 8 pass. It refuses catalog/skills files that are not mode 0600.
→ **Consequence:** any adapter must read snapshots in place. Copying a snapshot into a host config dir or GPT instructions both breaks the 0600 guard and leaks the catalog.

**Ledger [V]:** 42 rows; 18 are delegation-shaped, and **all 18 carry a free-text `task` field**. A draft additive v2 schema (adds `client`, `enforced`, `cost_basis`, `schema_version`) accepts all 18 existing rows (jsonschema 4.26). I ran no negative cases.
→ **Consequence:** the free-text `task` is a secret/PII leak surface the moment non-Hermes hosts write to the ledger. v2 requires a scrubber on append and bans host conversation text in `task`.

**Keys [V, read code]:** `catalog_refresh.py` resolves keys from env first, then the **macOS** login keychain (the comment says the fallback exists because Hermes strips provider credentials). Nothing I read covers Windows/Linux.
→ Do not promise Windows/Linux.

**Org [V]:** `org-chart.json` has only a `gaia` project team. **No Gearbox project orchestrator exists.**

**Hosts, from docs [R unless noted]:**
- *Claude Code:* hooks fire on `SessionStart`, `UserPromptSubmit`, `PreToolUse` (can block), `PostToolUse`, `Stop`; handlers can be shell, HTTP, MCP tool, or prompt; same hooks run in terminal, IDE, and Desktop app. Settings in `~/.claude/settings.json`, `.claude/settings.json`, `.claude/settings.local.json`, plus managed. Skills follow the open Agent Skills standard. **`claude mcp add <name> <commandOrUrl> [args...]` exists [V, ran `--help`].** Whether `UserPromptSubmit` can *block* a prompt: [?].
- *ChatGPT Desktop / Codex:* secondary sources say the desktop app (Chat + Work + Codex) adds **STDIO or Streamable-HTTP MCP servers** under Settings and **shares `~/.codex/config.toml` with Codex CLI**. Codex reads `AGENTS.md`. Whether *Chat* mode (not just Codex) calls a locally configured STDIO tool: **[?]**. Exact config keys: [?].
- *ChatGPT web:* custom MCP servers are **remote-only**, web-only, plan-gated (full for Business/Enterprise/Edu; Pro read/fetch; Free/Go/Plus none); a laptop server needs OpenAI's Secure MCP Tunnel. Jerry's plan tier: [?]. A hosted endpoint is also **parked** (hosting #124/#126).
- *Pi:* assuming this means `badlogic/pi-mono` coding agent (**D1**). Extensions are TypeScript modules in `~/.pi/agent/extensions/` or `.pi/extensions/`; `pi.registerTool()`, lifecycle events, `on("tool_call")` can block; skills are Markdown; **extensions run with full system permissions**. My sources were doc mirrors and forks, not first-party, and Pi isn't installed here. Native MCP support: [?].

## §3 Architecture — one core, one contract, thin per-host config
1. **Core (single source):** catalog, skills, ledger, router stay where they are; adapters never fork them.
2. **Gearbox MCP server (stdio) + CLI** wrapping the existing router/ledger/skills. This is the shared interface. By the docs above it reaches Claude Code (`claude mcp add`) and ChatGPT Desktop/Codex (MCP settings) with **configuration, not new code per host** [A, to be proven in P1/P2]. Pi gets a small TS extension that calls the same CLI. Hermes already works natively.
3. **Contract v0.1:** tool set, request/result shapes, ledger entry v2, skill manifest, no-secrets rule, version handshake that **fails closed**.

**Tool tiers (Worf-reviewed):**
| Tier | Tools | Notes |
|---|---|---|
| 0 read | `gearbox.route`, `gearbox.skills_list/get`, `gearbox.budget_status`, `gearbox.verify` | no side effects |
| 1 write | `gearbox.ledger_append` | scrubbed, append-only, single writer |
| 2 spend | `gearbox.delegate` (Gearbox itself calls EnMaaS) | **not in v1 unless D4 says so** |

## §4 What "routing" and "caps" honestly mean off-Hermes
- Gearbox cannot change the model a host is *already running as its own session*. In Claude CLI and ChatGPT Desktop, `route` is **advisory** (a recommendation plus reason) unless the host can be pointed at EnMaaS or Gearbox executes the call (Tier 2). Upside spike [?]: whether Claude Code can be pointed at `enmaas-anthropic` (custom base URL + key), which would make routing and metering real; I'm going from memory of that setting and did not verify it.
- The Gearbox meter ($300 default; $240/$270/$285 thresholds) measures **EnMaaS-routed spend only**. Host-side spend (Anthropic or OpenAI plan usage) is invisible to it [A].
- Therefore every ledger row carries `enforced` (true = written by a hook or by Gearbox itself; false = the model chose to call `ledger_append`) and `cost_basis` (`measured|estimated|unknown`). Unknown ≠ zero, matching the existing routing contract.

## §5 Install stories (TARGETS — each is proven in its phase, none is verified yet)
- **Claude CLI:** clone repo → `claude mcp add gearbox <node-command> src/mcp.js` with `GEARBOX_BUDGET_DIR` set → copy Compass skill into the skills dir → add one `PostToolUse` hook that appends a ledger row → run `gearbox verify`.
- **ChatGPT Desktop (Codex first):** add the same STDIO server in Settings → MCP servers (or the shared `~/.codex/config.toml`) → add an `AGENTS.md` snippet pointing at skill sources → run the verify prompt. *Chat mode:* P2 spike decides if it's supported at all.
- **Pi:** install Pi (open source; **needs Jerry's OK, D2**) → drop the extension in `~/.pi/agent/extensions/` → `/reload` → verify.
- **Keys:** never in prompts, instructions, GPT/connector text, `AGENTS.md`, or ledger. Env var or macOS keychain only, per `catalog_refresh.py`'s existing order.
- **Tribble roster off-Hermes:** the org chart is *data*, not processes. A manifest (name, role, skills, delegation level) is rendered per host as agent docs / extension config / a manifest doc; agents are roles a session plays, accountable through `client` + `agent` in the ledger. **Not promised:** background autonomy, cross-session memory, scheduled work outside Hermes.

## §6 Phases (caps are proposed LLM-spend ceilings [A], against Jerry's single monthly meter)
Per phase: one delegation level, max 2 concurrent agents, Worf PASS before commit, ledger entry per subtask, max 3 QA-loop iterations then escalate to Jerry.

**P0 Contract + key/secret spike — $0, S.** Finalize contract and ledger v2; build the scrubber; spike key handling for the three hosts. *Acceptance:* contract validates against the real `ledger.jsonl`, `live-catalog.json`, `live-skills.json`; **≥10 negative fixtures rejected**: secret-shaped string in `task`; Bearer-token-shaped string; unknown contract version; missing `client`; missing/`null` cost without `cost_basis:unknown`; catalog write attempt; snapshot copied to a non-0600 path; mirror claiming to be canonical; ledger row from a client not in the allowlist; `enforced:true` with no hook provenance. *Gate:* Worf threat model.

**P1 MCP core + Claude CLI — $5, M.** Build the Tier 0/1 server and CLI; install into Claude Code. *Acceptance:* install→verify→ledger loop from a clean `~/.claude`; a routed decision lands as a v2 row; a hook-written row is `enforced:true`; a model-written row is `enforced:false`; **forced-low-cap: `budget_status` reports refuse, and I record whether the host actually honored it (documented either way)**; hostile hook input cannot write outside the ledger. Include the `enmaas-anthropic` base-URL spike. *Gate:* Worf (hook escalation, permission spread).

**P2 ChatGPT Desktop + Codex — $5–8, M.** Same server, via MCP settings. First task: **spike whether Chat mode can call a local STDIO tool**; if not, Chat is out of v1 and documented as such. *Acceptance:* Codex path passes install→verify→ledger; secret-shaped string cannot reach `AGENTS.md`/instructions (negative test); README lists what is not promised. *Gate:* Worf; Iris for any user-facing copy.

**P3 Pi — $5, M.** Install Pi (D2), thin TS extension calling the CLI. *Acceptance:* as P1; an extension cannot call the ledger without the scrubber; Pi's full-permission model documented as a risk, not hidden. *Gate:* Worf.

**P4 Convergence + workforce manifest — $10, M.** One day, one task shape, all homes → ledger rows reconcile by **coverage** (rows written ÷ routed tasks, split by `enforced`), not by "exact" — model-dependent homes can't promise completeness. Manifest rendered per home; Router Agent re-rank runs over the combined ledger. *Gate:* Worf + Scotty-CTO joint.

**Out of v1 unless decided:** ChatGPT **web** Chat (needs plan tier + remote endpoint, and hosting is parked), Tier 2 `delegate`.

## §7 Risks and what NOT to promise (ranked)
- **R1 Secrets.** Free-text `task` is already in the ledger; keys exist in env/keychain. Scrubber + no-secrets negative tests gate every phase.
- **R2 Permission spread.** Pi extensions run with full system permissions; Claude hooks can run arbitrary commands. Adapters must be narrower than the host. Worf reviews escalation paths.
- **R3 False assurance.** Do **not** promise: total-spend control across hosts; model switching of a host's own session; guaranteed ledger completeness off-Hermes; scheduled/background work; Windows/Linux.
- **R4 Host API drift.** MCP and extension surfaces move fast; contract version fails closed.
- **R5 Fork risk.** Any copied catalog/skill/ledger kills the single-source rule; catalog changes only via `pending-model-change`.
- **R6 Meter blind spot.** Four homes spend more; the shared meter sees only EnMaaS calls.
- **R7 Unverified hosts.** Pi and Codex CLI aren't installed here, so two of three adapters rest on docs until P2/P3.

## §8 Ledger + dual QA
Existing fields, plus `client`, `agent`, `enforced`, `cost_basis`, `contract_version`. QA #1 = Gearbox orchestrator against acceptance; QA #2 = Worf (security), Scotty-CTO (technical), Iris (UX copy). Fixes → `/loop`, max 3, then Jerry.

## §9 Decisions needed (not mine)
- **D0** v1 vs v2 vs merge · **D1** confirm "Pi" = `badlogic/pi-mono` · **D2** OK to install Pi and Codex CLI locally for verification (open source, no paid sub) · **D3** ChatGPT plan tier, and whether web Chat is in scope given parked hosting · **D4** advisory-only v1, or allow Tier 2 `delegate` (spend authority) · **D5** ratify/replace caps with Router Agent's matrix; confirm the shared meter covers EnMaaS spend only · **D6** is `workforce.json` contract-native or a convention.

## §10 Handoff status
Not committed or pushed. **Not handed off:** no Gearbox orchestrator exists in `org-chart.json`; Tribble should create it (naming convention and context-first rule are in recent commits 60ecbbd and 44ff5a1, **which I did not read**). Router Agent's routing package: not received. I created nothing and messaged no one.

---

## Addendum D — 2026-12-09 unblock: Brid prep shipped (P0 + MCP core + registration gate)

**Trigger (Jerry, via scotty, 2026-12-09):** unblock prep for Brid — an Associate **not on Hermes Agent**, harness unspecified — so non-Hermes hosts can run the Gaia loop; add an EnMaaS registration gate to onboarding that surfaces https://harness-configs-b6ab21.pages.redhat.com/ before Gearbox activates. Constraints: no unverified availability claims, preserve identities/history, keep secrets out of logs. Task t_3d70f5ae, 💰$0 (no LLM spend; local code + docs only).

**What shipped (this pass, gearbox repo):**
- **P0 contract** — `src/contract.js`: `gearbox/0.1` fail-closed version handshake; client allowlist `contract/clients.json` (hermes, claude-code, codex, chatgpt-desktop, pi, opencode, goose, brid — each with an honest `verified` note); ledger v2 additive schema (`client`, `agent`, `enforced`, `cost_basis`, `contract_version`, `schema_version`); scrubber (Bearer/JWT/sk-/glpat-/ghp_/xox/AKIA/private-key/env-assignment/basic-auth-url → append REJECTED, hits never echo text); unknown≠zero cost rules; `enforced:true` requires hook provenance. `readLedgerRows` is a top-level-value scanner — the live ledger (234 physical lines = **213 JSON values** at pass start: one pretty-printed entry spans lines 72–94, and line 149 holds two concatenated values) defeats a line-based reader, which loses every row after line 149. History accepted via `v1-compat`, nothing rewritten.
- **MCP core + CLI** — `src/mcp.js`: stdio JSON-RPC 2.0 server **and** one-shot CLI, zero npm deps. Tier 0: `gearbox.route` (advisory off-Hermes, note attached to every result), `gearbox.skills_list/get`, `gearbox.budget_status` (cap/thresholds/ledger-mtd + meter-scope honesty + registration), `gearbox.verify`. Tier 1: `gearbox.ledger_append` (unknown args rejected at the door; client from allowlist; server-stamped version; `enforced` assertions rejected). Tier 2 `gearbox.delegate` does not exist (D4 open).
- **Registration gate** — `src/registration.js` (presence-only env/keychain check; never reads or logs the value) + hard gate in `scripts/install.sh` before any write (exit 1 + registration URL; `--skip-registration-gate` for CI) + surfaced in `gearbox.verify` + ONBOARDING.md step 1.
- **Hermes writer upgraded** — `src/delegation_hook.js` now emits v2 rows (`client: hermes`, `enforced: true`, `cost_basis`, versions) through the same scrubber (secret-shaped task label → placeholder, record never dropped, minimal-row fallback on contract rejection).
- **Host cards** — `hosts/README.md` (contract, two surfaces, gate, honest limits, verified-availability table), `hosts/claude-code.md` (P1 recipe grounded in the harness-configs page), `hosts/brid.md` (harness-agnostic paths A/B/C; no claims about her harness).

**Evidence [V, this pass]:** 57/57 repo tests (`node --test`), incl. 15 negative contract fixtures + real-ledger v1-compat (all 213 pre-existing history values accepted) + real-stdio end-to-end (`initialize → tools/list → verify → route → ledger_append` against a child process, temp budget dir). Gate: unregistered run exits 1 with the URL and writes nothing (shimmed keychain, checksummed files); registered run proceeds (real keychain). **harness-configs page verified live 2026-12-09 (HTTP 200)** — tested EnMaaS recipes exist for Claude Code, Pi, Codex, ChatGPT desktop, OpenCode, Goose; gateway `https://api.enmaas.devshift.net`; key via Atlas onboarding (VPN).

**Corrections to this plan's open items:**
- **D1 (Pi identity):** harness-configs' pi page references `earendil-works/pi` (env override `PI_CODING_AGENT_DIR`, `auth.json`, `models.json` providers) — not `badlogic/pi-mono` as §2 assumed. Re-confirm before P3.
- **§2 ledger numbers stale:** Kirk saw 42 rows; at this pass the file is 234 physical lines = 213 JSON values (the multi-line + concatenated-value quirks above), ~197 carrying free-text `task`. The R1 free-text surface is bigger than drafted; the scrubber gates all NEW appends. **Retroactive scrub of legacy rows deliberately NOT done** (preserve history; Jerry/Worf decision if wanted).
- **Claude→EnMaaS spike (§4 upside):** partially answered by harness-configs — the tested recipe points Claude Code at `ANTHROPIC_BASE_URL=https://api.enmaas.devshift.net`, which makes host spend EnMaaS-routed and meter-visible. Wiring Gearbox's router into that pinning remains P1 work.

**Not done / still gated:** per-host installs into live configs (P1 Claude CLI incl. PostToolUse hook + `enmaas-anthropic` base-URL spike; P2 ChatGPT Desktop/Codex incl. the Chat-mode STDIO spike; P3 Pi incl. D2; P4 convergence by coverage). ChatGPT web Chat still out. Local commit made; **push deferred to post-Worf** per fleet precedent (P0-ratified local-commit-before-Worf pattern). Worf review is the terminal action of t_3d70f5ae.
