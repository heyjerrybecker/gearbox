# OpenCode — Gearbox Host Card (P3)

**Status: VERIFIED [V 2026-12-10] — canonical factory trace PASS: `hosts/traces/opencode/gbt_opencode_20261210172812_1ycj/`** (worker → machine gate FAIL on the seeded gap → review REVISE → 1 revision → machine+review PASS; 8 shared-ledger rows: 4 model-written `enforced:false` through OpenCode's NATIVE gearbox MCP wiring, 4 factory-wrapped `enforced:true`; budget guarded 3×).
Reproduce: `node src/factory.js trace --harness opencode` (export `ENMAAS_API_KEY` first).
Binary: `opencode v2.5.1` (`npm install -g @opencode/cli`, open source).

## What is live on this machine [V 2026-12-10]

- Clean-room per trace: `OPENCODE_CONFIG_DIR=<wiring>/opencode-config` + `opencode
  --standalone run` (private server; the harness-configs recipe documents exactly this
  throwaway pattern). The trace never touches the v2 background server.
- Provider block per the harness-configs opencode recipe: `zai/glm-5.3` →
  `rits/zai-org/glm-5-3` at `https://api.enmaas.devshift.net/v1`, key via
  `ENMAAS_API_KEY` env (keychain-sourced at launch, never on disk).
- gearbox MCP server in the config (`mcp.gearbox`, `GEARBOX_CLIENT=opencode`) —
  OpenCode has native MCP support (`opencode mcp` subcommand).
- Smoke test [V]: `opencode --standalone run "Reply exactly OK" --format json` →
  "OK" with `step-finish` reporting `cost` + tokens. OpenCode self-reports cost over
  measured tokens (list-price basis → `cost_basis: estimated` in our rows).

## How the factory drives it

`opencode --standalone run --archived --auto --format json "<brief>"` in the per-session
cwd. `--archived` keeps scripted sessions out of session lists; `--auto` auto-approves
permissions that are not explicitly denied (the trace's permission surface is
OpenCode's own config — noted for Worf; narrowing via config is future work).

## Honest limits specific to this host

- The v2 background server keeps the env it started with — after key/config changes a
  running server answers with stale keys (401s). Traces avoid it entirely via
  `--standalone`.
- User-scope install (optional, real story): `opencode mcp add gearbox --global
  --env GEARBOX_CLIENT=opencode --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget
  -- node $HOME/gearbox/src/mcp.js` · rollback: `opencode mcp remove gearbox --global`.
- Not promised: tighter permission pinning than `--auto`, cost numbers beyond
  host-reported estimates.
