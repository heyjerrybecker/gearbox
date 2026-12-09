# Gearbox Cross-Platform Plan (Kirk v1)

**Author:** Kirk (Product, picard) · **Input:** `docs/gearbox-cross-platform-brief.md`
**Status:** DRAFT — not committed, not handed off. Product scope only; engineering design (wire formats, sync mechanics, code) is Scotty-CTO's to specify.
**Companions:** `docs/gaia-ges-plan.md` (Gaia GES, shows the house style: caps, gates, negative tests), `docs/tribble-fleet-plan.md` (roster rules).

## Evidence labels
**[V]** verified this session · **[R]** read in a source, not independently tested · **[A]** assumption/recommendation · **[?]** unknown

---

## §1 Product statement

One install, four homes. The Gearbox value — model routing over a live catalog, the Compass skill library, a shared spend ledger, and the Tribble workforce discipline — must be usable from **Hermes, Claude CLI, Pi, and ChatGPT Desktop (Chat + Codex)** without each client re-implementing it. Gearbox becomes a **service + contract**; each client gets a thin **adapter**. The adapter is the product surface; the catalog, ledger, and skills are the product core and stay single-sourced.

**Non-goal:** making all four clients feature-identical. Adapters expose the *subset* each host can honor (§4) and degrade honestly where they can't (§7).

## §2 What exists today (baseline)

Per the brief, all **[R]** unless noted:
- Hermes-only: `src/router.js`, `live-catalog.json` (40 models), `live-skills.json` (748→12 Compass), `ledger.jsonl`, `enmaas_poller.sh` + `budget_poller_cron.sh` dual-meter ($300 default cap; $240/$270/$285 thresholds), Tribble bot-factory + fleet plan, project orchestrators (Gaia/Gearbox/Jira Alt/PLM), dual QA (#1 project → Router Agent C-suite → /loop), Router Agent recursive ledger→matrix re-rank.
- Gearbox page `docs/index.html` generalized to Associate (6900dff), live at heyjerrybecker.github.io/gearbox.
- Missing: the three target clients lack `profiles/*`, `model_map`, keychain `key_cmd`, `HERMES_HOME`. Their native extensibility: Claude CLI (skills/plugins/hooks), Pi (extensions/tools), ChatGPT Desktop (Custom GPTs / connectors / Canvas / Codex bridge).

**Implication [A]:** the Hermes keychain and profile layer cannot be assumed anywhere else. Key handling is the first hard problem (§6), before routing.

## §3 Architecture shape (product-level)

Three layers, one contract between them:

1. **Core (single source of truth):** catalog, ledger, skill library. Wherever they physically live, there is exactly one authoritative copy per artifact; adapters never fork them. [A] Preference: core stays file/HTTP-accessible so all four homes can read it without new infrastructure; exact mechanism (shared dir, small local service, sync shim) is **Scotty-CTO D2**.
2. **Contract (§5):** the schema + behavioral rules every adapter must honor — routing request/result shape, ledger entry, skill manifest, budget check, no-secrets rule. Versioned; adapters declare a contract version and fail loudly on mismatch rather than silently degrading.
3. **Adapters (§4):** per-client shims that speak the contract using that client's native extension points. Persistence strategy is per-adapter (what persists vs. ephemeral per session).

## §4 Adapter matrix

Capabilities rows; ✅ native fit, 🟡 shim/partial, ❌ not promised (§7).

| Capability | Hermes | Claude CLI | Pi | ChatGPT Desktop |
|---|---|---|---|---|
| Model routing (catalog + router) | ✅ | 🟡 via hooks/skills calling router | 🟡 via extension/tool | 🟡 Chat: connector to router; Codex: bridge |
| Compass skills | ✅ | ✅ skills are native | 🟡 tools wrap skill manifests | 🟡 Custom GPT instructions + Canvas docs |
| Ledger (append per subtask) | ✅ | ✅ hook appends | ✅ extension appends | 🟡 connector writes; Chat UX is weakest |
| Budget caps + pollers | ✅ dual-meter | 🟡 pre-call gate shim | 🟡 | 🟡 best-effort via connector; **no local cron guarantee** |
| Tribble workforce (persistent bots) | ✅ | 🟡 persistent = files, bots = roles | 🟡 | 🟡 manifest-as-docs, no live roster (§6.4) |
| Dual QA / Router Agent re-rank | ✅ | ✅ scriptable | ✅ | 🟡 manual discipline, not enforced |
| Key handling | ✅ keychain | 🟡 env/OS keychain via hooks | 🟡 | 🟡 connector-held, never in GPT text |
| Persistence | ✅ profiles | 🟡 project files (CLAUDE.md/skills dir) | 🟡 per extension | ❌ Chat sessions ephemeral; Codex workspace |

Per-adapter scope one-liners:
- **Claude CLI adapter:** router invoked through a hook/skill; Compass skills vendored into the skills dir; ledger appended by a post-tool hook; Tribble roster expressed as files + agent docs. Strongest non-Hermes candidate — most infrastructure is scriptable locally.
- **Pi adapter:** router + ledger + skills exposed as Pi extensions/tools wrapping the same core artifacts.
- **ChatGPT Desktop adapter:** thin. Router via connector; skills as Custom GPT instructions referencing canonical skill docs (Canvas-hosted copies, clearly marked as mirrors); ledger via connector write; no promises about local scheduling or persistence. **Codex bridge** gets the fuller experience; Chat gets read-mostly.

## §5 Shared contract v0.1 (product requirements, not schema)

**[A]** All proposed; Scotty-CTO owns the actual schema and validation.

1. **Routing request:** intent + task metadata in, `{model, reason, cost_estimate, fallback_chain}` out. Same semantics in all four homes.
2. **Catalog:** one `live-catalog.json`; adapters read, never write; model changes flow through `pending-model-change` review, not ad-hoc edits.
3. **Ledger:** one append-only `ledger.jsonl` (or per-home shims that **converge into the same ledger**, per D2). Every routed subtask appends: home, model, tokens/cost, task ref, outcome. No secrets in entries — ever (Worf gate).
4. **Skills:** one skill library; each adapter surfaces it through its native mechanism. A skill used from any home is the same skill, same instructions, same version; mirrors are read-only copies with a canonical-source pointer.
5. **Budget:** every adapter performs a pre-call cap check against the same thresholds ($300 default; warn $240/$270/$285 behavior preserved) and refuses (or downgrades routing) at cap. A home that cannot enforce pre-call checks does not get autonomous paid calls (§7).
6. **Versioning:** contract version stamped; adapter startup verifies compatibility and fails closed on mismatch.
7. **No-secrets rule:** keys enter only via the host-appropriate secret store; logs/ledger/instructions never contain them.

## §6 Phases, $ caps, and gates

Caps are proposed ceilings on LLM spend [A], for the Router Agent to replace (per GES precedent). Standard per-phase discipline: one delegation level, max 2 concurrent agents, Worf PASS before commit, ledger entry per subtask, max 3 QA-loop iterations then escalate to Jerry.

**P0 Contract & key spike — $0, size S.**
Write the v0.1 contract schema (Scotty-CTO pairing), validate against real ledger/catalog/skill artifacts, and spike key handling per non-Hermes client (env vars / OS keychain / connector-held) with a no-secrets-in-logs audit.
*Acceptance:* contract validates against current `ledger.jsonl`, `live-catalog.json`, `live-skills.json` fixtures; ≥8 negative fixtures rejected (secret-shaped strings in ledger, unknown contract version, missing cost field, forked catalog write, ad-hoc model change, cap bypass, skill mirror that claims canonical, ledger entry without home tag). *Gate:* Worf key-handling + secret-leak threat model.

**P1 Claude CLI adapter — $5, size M.** First adapter because its extension model is closest to scriptable local files.
*Install story (target):* clone/point at the repo, copy skills into the skills dir, set one hook + one env var for the key, run `verify`. *Acceptance:* install→verify→ledger-log loop passes end-to-end from a clean machine; routing decision logged with cost; cap refusal tested (forced low cap → refusal observed in ledger); Compass skill invoked from Claude CLI produces a ledger entry identical in shape to a Hermes entry. *Gate:* Worf (permission spread, hook escalation paths).

**P2 Pi adapter — $5, size M.**
*Install story:* enable extension(s) pointing at the same core; verify command; same acceptance shape as P1. *Acceptance:* as P1, plus confirmation that Pi cannot bypass the pre-call cap check. *Gate:* Worf.

**P3 ChatGPT Desktop adapter — $10, size M–L.** Highest UX variance; scope discipline matters most here.
*Install story:* import Custom GPT / connect connector; paste nothing secret; run the verify prompt; ledger receives a test entry. *Acceptance:* Codex path achieves install→verify→ledger-log; Chat path achieves read + best-effort ledger; documented list of what is NOT promised (§7) is in the adapter README; secret-shaped strings cannot reach GPT instructions (negative test). *Gate:* Worf (secrets into GPT config, connector scope), Iris for the Chat UX copy.

**P4 Shared-contract hardening + workforce org — $10, size M.**
One ledger convergence proof across all four homes (same day, same task shape, four entries, one reconciliation); Tribble roster expressed per home (persistent files where possible, manifest docs where not); C-suite/project-team roles mapped (§6.4); dual QA wired.
*Acceptance:* cross-home ledger reconciliation exact; a skill edited at source shows updated in all homes after refresh (staleness detection works); Router Agent re-rank runs over the combined ledger. *Gate:* Worf + Scotty-CTO joint PASS.

### 6.4 C-suite and project teams without a persistent roster
[A] Where a client has no live bot roster: the *org chart is data*, not processes. A `workforce.json` (roster: name, role, skills, delegation level, budget authority) is part of the contract; each adapter renders it as its native equivalent — Claude CLI agent docs, Pi extension config, ChatGPT a manifest doc the model reads. Agents are instantiated per-session from the manifest; the ledger's `home` + `agent` fields keep accountability even when the "agent" is a role played by a session. What we do not promise: background autonomy, cross-session memory, or scheduled work outside Hermes.

## §7 Risks — what NOT to promise per client (ranked)

- **R1 Secret handling** — the brief's #1 gap. No adapter ships without the P0 spike; keys never in prompts, instructions, GPT config text, or ledger. Worf-gated per phase.
- **R2 Permission spread** — each host has a different permission model; adapters must be more restrictive than the host allows, not less. Claude CLI hooks and Pi tools are the main surfaces; Worf reviews escalation paths.
- **R3 Rate limits / API drift** — clients change extension APIs; contract versioning fails closed. ChatGPT Desktop (Custom GPTs/connectors) drifts most [A].
- **R4 UX deltas** — Chat cannot do scheduled, persistent, or file-local operations. Promise: read + best-effort ledger + skill docs. Do not promise: local polling, autonomous background agents, guaranteed pre-call caps in Chat.
- **R5 Catalog/ledger fork risk** — the moment a home edits its "copy," the contract is dead. Catalog writes go only through `pending-model-change` review; ledger is append-only from all homes; forks fail verification.
- **R6 Cost blowout from four homes** — more homes, more spend. Caps are per-ledger, not per-home (one shared meter) [A]; the Router Agent to ratify or split (D4).

## §8 Acceptance (overall)

Each adapter has: (1) an install→verify→ledger-log loop that passes from clean state; (2) $ caps enforced (or the adapter is read-only where it can't enforce them); (3) Worf PASS recorded before commit; (4) zero secrets in logs/ledger/instructions (negative-tested); (5) Scotty-CTO pinned as owner of the engineering contract, with adapter owners named per home. Program PASS = P0–P4 gates green + cross-home reconciliation exact.

## §9 Decisions needed (not mine)

- **D1** Ratify the four-home scope (brief says Claude CLI, Pi, ChatGPT Desktop — confirm Codex is in, other clients out for v1).
- **D2** Core hosting: shared files vs. small service vs. per-home sync shims — Scotty-CTO.
- **D3** One shared budget meter vs. per-home caps — Router Agent.
- **D4** Ratify/replace the $ caps above with Router Agent's routing matrix.
- **D5** ChatGPT Desktop Chat v1 depth: read-only vs. best-effort ledger writes.
- **D6** Whether `workforce.json` becomes contract-native or stays a Gearbox convention.

## §10 Handoff status

Not committed or pushed. Not handed to the Gearbox Project Orchestrator — per the brief, handoff requires orchestrator existence confirmation (create via Tribble if needed) and distribution with detailed bot instructions, dual QA, and Router Agent routing per subtask. That's the next step once D1–D4 land.
