# Claude Code — Gearbox Host Card (P1)

**Status: VERIFIED [V 2026-12-10] — install→verify→ledger loop ran live, worker + review gate + ledger all proven.**
Canonical trace: `hosts/traces/claude-code/gbt_claude-code_20261210171829_rt2l/` (`trace.json`, `trace.md`) — verdict **PASS**.
Reproduce: `node src/factory.js trace --harness claude-code`.

## What the trace proved (evidence, not vibes)

- **Worker sessions executed real work** in `claude -p` headless mode (claude-haiku-5-5 via the machine's EnMaaS-pinned `~/.claude/settings.json`), writing `src/ledger_stats.js` + tests in a sandboxed work dir.
- **Independent review caught a real compliance gap twice** (the R5 "unknown ≠ zero" requirement, deliberately omitted from the worker spec — stated in every trace, never hidden), and the **revision loop fixed it** (2 revisions, then machine+review PASS).
- **The machine gate paid for itself**: at iteration 2 the reviewer said PASS while the artifact still failed R5 — the factory's deterministic gate forced iteration 3. Review alone would have waved it through.
- **Three ledger writer classes landed on the shared ledger** (18 rows in the canonical trace): model-written `enforced:false` (Claude called `gearbox.ledger_append` through its own MCP wiring), factory-wrapped `enforced:true` (the factory hook), and **Claude Code's own PostToolUse hook rows** (`agent: "hook:posttooluse"`, enforced:true) — the P1 hook question answered: yes, the host honors `--settings` hooks in print mode.
- **Budget guard ran before every spawn** (4×), capping per-trace spend (`--max-spend`, default $0.50). Whole trace ≈ **$0.022 estimated** (list-price basis over measured tokens).

## How it is wired

1. **Model routing (machine-level, predates the factory):** `~/.claude/settings.json` already pins
   EnMaaS — `ANTHROPIC_BASE_URL=https://api.enmaas.devshift.net` + `apiKeyHelper` (keychain).
   Session spend on this machine is EnMaaS-routed and meter-visible. On any other machine,
   non-EnMaaS spend is invisible to the Gearbox meter (unknown ≠ zero).
2. **Per-trace (hermetic, what the factory runs):** `--mcp-config wiring/mcp.json` (gearbox stdio
   MCP, `GEARBOX_CLIENT=claude-code`) + `--settings wiring/settings-with-hook.json`
   (PostToolUse → `src/hooks/claude_posttooluse.js`) + `--permission-mode acceptEdits`
   + an explicit `--allowedTools` list. **MCP tool names in permission rules use underscore
   mangling**: `mcp__gearbox__gearbox_route`, not the dotted tool name — a headless session
   otherwise DENIES the call (learned live [V 2026-12-10], fixed in `src/adapters/claude-code.js`).
3. **User-scope install (the real install story, optional and reversible):**

```
claude mcp add gearbox --scope user \
  --env GEARBOX_CLIENT=claude-code \
  --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget \
  -- node $HOME/gearbox/src/mcp.js
```

Rollback: `claude mcp remove gearbox --scope user`.

## Honest limits specific to this host

- Telemetry/error-reporting env vars per the harness-configs privacy notes; side-channel model
  requests (safety checks, session titles) are NOT fully disabled by those flags.
- Host-side spend on any non-EnMaaS route is invisible to the Gearbox meter.
- Route results are ADVISORY — the factory pins claude-haiku-5-5 for trace sessions regardless
  of what `gearbox.route` recommends (decision-vs-actual recorded in every step).
- The machine owner's global hooks (SessionStart/UserPromptSubmit/Stop) also run in trace
  sessions; the factory does not touch global settings.
- Not promised: model switching of a live session, guaranteed ledger completeness off-Hermes,
  background autonomy, Windows/Linux.
