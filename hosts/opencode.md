# OpenCode — Gearbox Host Card (P3)

**Status: VERIFIED [V 2026-12-10] — canonical factory trace PASS under DENY-FIRST permission pinning: `hosts/traces/opencode/gbt_opencode_20261210181443_ybim/`** (worker → machine gate FAIL on the seeded R5 gap → review REVISE → 1 revision → machine+review PASS; 8 shared-ledger rows: 4 model-written `enforced:false` through OpenCode's NATIVE gearbox MCP wiring, 4 factory-wrapped `enforced:true`; budget guarded 3×). No in-session shell anywhere in the trace — the factory-side machine gate stays ground truth. The pre-pin canonical trace (`gbt_opencode_20261210172812_1ycj`, PASS under `--auto`) and an honest pinned-config ESCALATE run (`gbt_opencode_20261210180645_kyb6`, see honest limits) remain in the tree as point-in-time evidence.
Reproduce: `node src/factory.js trace --harness opencode` (export `ENMAAS_API_KEY` first; run under a node build where `node --test <dir>` scans directories — v26.12.1 here, see honest limits).
Binary: `opencode v2.5.1` (`npm install -g @opencode/cli`, open source).

## What is live on this machine [V 2026-12-10]

- Clean-room per trace: `OPENCODE_CONFIG_DIR=<wiring>/opencode-config` + `opencode
  --standalone run` (private server; the harness-configs recipe documents exactly this
  throwaway pattern). The trace never touches the v2 background server.
- Deny-first permission pinning in that config (t_896eb435, replacing `--auto`):
  v2 `permissions` are ordered rules, last-match-wins, over an allow-all base
  policy — so the generated config leads with a catch-all `{action: "*", effect:
  "deny"}` and re-allows ONLY: reads/writes inside this trace's job dir (escape
  shapes `/*` and `..`/`*../*` explicitly denied, `<jobDir>/*` re-allowed),
  glob/grep, and the four gearbox MCP tools. `policies` then hard-deny — beyond
  `--auto`, saved approvals, and agent-appended rules — every provider except zai
  (EnMaaS baseURL), every MCP server except gearbox, skills, plugins, websearch
  services, server pairing, and shell/webfetch/websearch/execute/subagent/
  question/external_directory.
- Verified live [V]: probe session under the pinned config — in-dir write
  SUCCEEDED; `/etc/hosts` read, `/tmp` write, and `../` write were all
  `Permission denied: external_directory` with `providerCall.executed:false`;
  shell and webfetch tools were absent from the model's toolset entirely (v2
  prunes denied tools, so the claude-code `--allowedTools` parity is literal);
  `gearbox_budget_status` answered; zero policy-validation warnings in the
  server log. In-trace proof from the canonical run: the worker's attempt to
  read `<gearbox>/contract/clients.json` was denied and the session adapted to
  green. Secret-scan (pattern + key-value) over all pinned-trace files: clean.
- Provider block per the harness-configs opencode recipe: `zai/glm-5.3` →
  `rits/zai-org/glm-5-3` at `https://api.enmaas.devshift.net/v1`, key via
  `ENMAAS_API_KEY` env (keychain-sourced at launch, never on disk).
- gearbox MCP server in the config (`mcp.gearbox`, `GEARBOX_CLIENT=opencode`) —
  OpenCode has native MCP support (`opencode mcp` subcommand).

## How the factory drives it

`opencode --standalone run --archived --format json "<brief>"` in the per-session
cwd — **no `--auto`** (t_896eb435): every permission resolves allow/deny inside
the generated config, so there is no approval residue left for a flag to widen.
Under the pinned config the model's visible toolset is exactly
write/edit/read/glob/grep + gearbox MCP tools.

## Honest limits specific to this host

- The v2 background server keeps the env it started with — after key/config changes a
  running server answers with stale keys (401s). Traces avoid it entirely via
  `--standalone`.
- glob/grep permission resources are patterns, not paths — their scan scope rides
  OpenCode's own location semantics rather than the job-dir fence (file reads and
  writes ARE path-fenced).
- v2 session-management tools (e.g. worktree list/remove) are not permission-gated
  by v2; they are inert for traces (sessions never run `--worktree` and job dirs are
  not opencode worktrees).
- The worker brief's in-session `node --test` step is unfulfillable under the pinned
  toolset — exactly as under claude-code (no Bash in its allowlist) — so workers
  ship tests they cannot execute in-session; the factory-side machine gate is the
  ground truth and the review→revision loop absorbs the difference.
- Machine-gate quirk (host node env, NOT an opencode or pinning defect):
  `node --test tests/` (bare directory) fails under some node builds on this
  machine (v22.22.3 and v26.0.0: `MODULE_NOT_FOUND` — treated as a module path)
  and works under others (v26.12.1: directory scan). The pre-pin canonical worker
  could work around it by creating `tests/index.js` (possible only with the open
  pre-pin shell). Pinned-trace evidence must be produced under a node build where
  the bare-dir form scans; the version-robust gate form is filed as follow-up
  card **t_3b07a964** (see trace `gbt_opencode_20261210180645_kyb6` for the
  honest ESCALATE outcome of running under a scanning-less node).
- User-scope install (optional, real story): `opencode mcp add gearbox --global
  --env GEARBOX_CLIENT=opencode --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget
  -- node $HOME/gearbox/src/mcp.js` · rollback: `opencode mcp remove gearbox --global`.
- Not promised: cost numbers beyond host-reported estimates, machine-gate
  invariance across node builds, or any opencode surface outside the pinned
  clean-room (background server, interactive TUI, Code Mode).
