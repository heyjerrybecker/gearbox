# Gearbox P0 Delegation — Contract & Key Spike

**Author:** Router Agent (improvement) · **For:** Gearbox Orchestrator
**Canonical plan:** `docs/gearbox-cross-platform-plan.md` @ `eaaafb5` (Kirk v2). This doc is a handoff artifact; where it disagrees with the plan, the plan wins.
**Scope:** P0 only — shared contract v0.1, ledger v2 + scrubber, 0600 guard, key/secret spike (incl. MCP Apps `ui://` spike). No code in this doc; sub-agents produce code/specs per the acceptance criteria in plan §6 P0.
**Open decisions that gate P0 work:** D0 (v1/v2/merge), D4 (advisory-only vs Tier 2 — affects contract fields), D5 (caps/meter ratification). Orchestrator: get D0 resolved before spawning C1; others can run in parallel with flags.

---

## Delegation table

| ID | Sub-agent task | Deliverable | Repos / paths | Files / specs / threads | Ownership & QA gates |
|---|---|---|---|---|---|
| C1 | **Shared contract v0.1** — author tool schemas (Tier 0/1), request/result shapes, skill manifest shape, no-secrets rule, version handshake that fails closed | `docs/contract-v0.1.md` + machine-readable schema files | `~/gearbox/` (main repo; read-only on existing sources) | Read: `ROUTER_SPEC.md`, `RUNTIME_ROUTING_CONTRACT.md`, plan §3–§4 (tool tiers), `src/router.js` (routeTask return shape `{model, provider, loe, skills_used, reason}`), `src/delegation_hook.js`. Threads: plan §2 ledger findings. Must honor: Tier 2 `delegate` is **out unless D4** | Owner: Project Team. Gate: Worf (fail-closed handshake, no-secrets rule). Orchestrator reviews against plan §3 verbatim |
| C2 | **Ledger v2 schema + scrubber** — finalize additive v2 (adds `client`, `agent`, `enforced`, `cost_basis`, `schema_version`, `contract_version`); build append-time scrubber; ban host conversation text in `task` | v2 JSON Schema + scrubber implementation + fixture suite (≥10 negative fixtures per plan §6 P0) | `~/gearbox/src/`, `~/gearbox/tests/`, ledger at `~/.hermes/workforce-budget/ledger.jsonl` (read existing 42 rows; 18 delegation-shaped — do not mutate) | Read: existing draft v2 schema from plan §2 [V] note (validated jsonschema 4.26, 18/18 rows pass); `workforce-budget/` dir; plan §4 `enforced`/`cost_basis` semantics (unknown ≠ zero); plan §8. Fixture list is enumerated verbatim in plan §6 P0 acceptance — treat as the test matrix | Owner: Project Team. Gate: Worf threat model (secret-shaped `task`, Bearer-token strings, hook provenance for `enforced:true`). QA #1: Orchestrator validates all 42 existing rows still validate and ≥10 negative fixtures reject |
| C3 | **0600 guard verification** — confirm catalog/skills/ledger snapshot mode-0600 enforcement extends to every new access path (MCP server, CLI, scrubber); negative test: snapshot copied to non-0600 path must be rejected | Test suite + short findings note | `~/gearbox/src/`, `~/gearbox/tests/` | Read: `src/router.js` (0600 refusal, `GEARBOX_BUDGET_DIR` override), `tests/router.test.js` (8 passing — extend, don't break); plan §2 consequence note (adapters must read snapshots in place; copying breaks guard and leaks catalog) | Owner: Project Team. Gate: Worf. Orchestrator: verify `router.test.js` still passes 8/8 plus new negatives |
| C4 | **Key/secret handling spike (3 hosts)** — map key resolution for Claude Code, ChatGPT Desktop/Codex, Pi against `catalog_refresh.py`'s env→macOS-keychain order; document Windows/Linux as out of scope | `docs/spike-keys.md` with evidence labels [V]/[R]/[?]/[A] matching plan conventions | `~/gearbox/scripts/catalog_refresh.py` (read), findings doc in `~/gearbox/docs/` | Read: plan §2 Keys finding, §5 Keys rule (never in prompts/instructions/GPT text/`AGENTS.md`/ledger). Blocked on **D2** for installing Pi/Codex CLI locally — run env/keychain analysis now, host-local verification flagged pending D2 | Owner: Project Team. Gate: Worf. Findings feed plan §7 R1 mitigation |
| C5 | **MCP Apps `ui://` spike** — determine whether OpenAI MCP Apps `ui://` surfaces are usable for Gearbox's contract (or whether STDIO/Streamable-HTTP path from plan §2 stands); research-only, evidence-labeled, no promises | `docs/spike-mcp-apps-ui.md` | Local research only; may reference `~/.codex/config.toml` if present (read-only) | Sources: plan §2 ChatGPT Desktop note (MCP servers under Settings, config shared with Codex CLI, Chat-mode support **[?]**), §7 R4 host API drift. Must flag plan-tier dependency (D3) if web surfaces required | Owner: Project Team. Gate: Worf + Orchestrator review that spike makes no unsupported promise (plan §7 R3). Output must keep contract version fail-closed |

---

## Cross-cutting rules for all sub-agents (Worf-gatable)

- **Delegation level:** one per sub-agent; max 2 concurrent agents (plan §6).
- **Every subtask writes a ledger entry** (existing v1 row until C2 lands v2; v2 rows after).
- **No secrets in any artifact** — scrubber rules apply retroactively to spike docs.
- **Worf PASS required before any commit**; max 3 QA-loop iterations (`/loop`), then escalate to Jerry.
- **Never fork the core:** catalog/skills/ledger/router are read in place; catalog changes only via `pending-model-change` (plan §7 R5).
- **Do not resolve D0–D6** — decisions belong to Jerry; sub-agents flag them.
- Spikes must use the plan's evidence labels ([V]/[R]/[?]/[A]); unknown ≠ zero-effort, it means ask.

## Sequencing

1. **Now:** C2, C3, C4 (parallel, ≤2 concurrent per plan), C5 (research, anytime).
2. **After D0 + C1 draft:** C1 finalizes contract informed by C2's ledger v2 fields.
3. **P0 exit:** all deliverables validated against real `ledger.jsonl`, `live-catalog.json`, `live-skills.json` + ≥10 negative fixtures rejected + Worf threat-model PASS (plan §6 P0 acceptance, verbatim).
