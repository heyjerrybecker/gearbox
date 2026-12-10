# Codex CLI — Gearbox Host Card (P2)

**Status: VERIFIED [V 2026-12-10] — canonical factory trace PASS: `hosts/traces/codex/gbt_codex_20261210173543_waqd/`** (3 workers, 3 independent reviews, 2 revisions; 12 shared-ledger rows: 6 model-written `enforced:false` via the gearbox CLI from inside sandboxed codex sessions, 6 factory-wrapped `enforced:true`; budget guarded 4×; user-scope install live).
Reproduce: `node src/factory.js trace --harness codex`.
Binary: `codex-cli 0.174.0` (homebrew). The desktop app's Codex mode shares
`~/.codex/config.toml` — see `hosts/chatgpt-desktop.md` for what that does and does
NOT claim.

## What is proven [V 2026-12-10]

- The factory's canonical trace ran worker + independent-review sessions **in this
  harness** (`codex exec`) and closed the loop through the shared ledger — see the
  latest trace under `hosts/traces/codex/`.
- User-scope install: `codex mcp add gearbox --env GEARBOX_CLIENT=codex --env
  GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget -- node $HOME/gearbox/src/mcp.js`
  → written to `~/.codex/config.toml` [V] (also the config the desktop app's Codex
  mode reads). Rollback: `codex mcp remove gearbox`.
- EnMaaS provider block (machine-level, predates the factory): `model_provider =
  "enmaas"`, base_url `https://api.enmaas.devshift.net/v1`, auth via
  `security find-generic-password … enmaas-api-key` — keychain-sourced, no key on disk.

## Hard-won facts (read before driving codex headless)

1. **`approval_policy = "never"` is REQUIRED for exec-mode MCP.** Without it every
   gearbox call dies with *"MCP tool call cancelled: interactive approval is
   unavailable in exec mode"* [V, learned live]. The factory's clean-room config sets
   it; with it, the only reachable non-sandbox tools are that config's own
   `mcp_servers` (gearbox) and shell stays sandboxed.
2. **Clean-room CODEX_HOME is non-negotiable.** The machine's global config carries
   ~18 MCP servers and ambient hooks — a two-word probe billed **203,206 input
   tokens** (~$0.15 list) and injected unrelated personal context into the session
   [V, probe saved]. The factory generates `wiring/codex-home/config.toml` with
   ONLY: enmaas provider (keychain auth command), gearbox MCP, GLM-5-3, reasoning
   low, trusted project dirs.
3. Codex sessions emit JSONL (`--json`): `item.completed` agent_message = reply,
   `mcp_tool_call` events = in-harness MCP evidence, `turn.completed` = usage tokens.

## Honest limits specific to this host

- `--ephemeral` keeps trace sessions out of the codex session store.
- Cost rows for codex sessions: GLM-5-3 list price × measured tokens
  (`cost_basis: estimated`).
- Not promised: ChatGPT desktop Chat mode (see its card), hook-provenance rows
  (no codex hook is configured; the factory wrapper carries `enforced:true`
  provenance), background autonomy.
