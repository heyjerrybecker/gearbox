# Claude Code — Gearbox Host Card (Phase 1 recipe, not yet installed)

**Status: RECIPE ONLY.** The install→verify→ledger loop in a live `~/.claude` has NOT
been run (that is P1 acceptance, Worf-gated). What is verified today: Claude Code is
installed locally [V 2026-12-09]; the EnMaaS client recipe below is from the Red Hat
harness-configs claude-code page (fetched 2026-12-09, HTTP 200 — tested by that team);
the Gearbox MCP core passes its stdio end-to-end loop locally [V].

## 1. EnMaaS first (registration gate)

Register at https://harness-configs-b6ab21.pages.redhat.com/ (Atlas onboarding flow,
VPN), then point Claude Code at the gateway per the harness-configs recipe — merge into
`~/.claude/settings.json`:

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://api.enmaas.devshift.net",
    "ANTHROPIC_API_KEY": "your-enmaas-key",
    "CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY": "1",
    "DISABLE_TELEMETRY": "1",
    "DISABLE_ERROR_REPORTING": "1",
    "DISABLE_FEEDBACK_COMMAND": "1",
    "CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY": "1",
    "CLAUDE_CODE_USE_VERTEX": "",
    "ANTHROPIC_VERTEX_PROJECT_ID": "",
    "CLOUD_ML_REGION": ""
  }
}
```

Full notes (key-prompt gotcha, Vertex cleanup, hosted-model pinning, GLM classifier
timeout) live on the harness-configs page — read it before installing; the exact tested
file is `configs/claude/settings.json` in the harness-configs repo.

## 2. Add the Gearbox MCP server

```
claude mcp add gearbox --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget --env GEARBOX_CLIENT=claude-code -- node /path/to/gearbox/src/mcp.js
```

(`claude mcp add` exists [V — `--help` ran]; exact flag syntax should be re-checked
against the installed version at install time.)

## 3. Verify, then use

```
node /path/to/gearbox/src/mcp.js gearbox.verify
```

In-session: ask Claude to call `gearbox.route` before delegating anything nontrivial,
and `gearbox.ledger_append` after each task with a **short** task label. Route results
are advisory — Claude Code's own model choice stays with Claude Code unless you pin it
via the env block above.

## Honest limits specific to this host

- Telemetry/error-reporting env vars per the harness-configs privacy notes; side-channel
  model requests (safety checks, session titles) are NOT disabled by those flags.
- Host-side spend on any non-EnMaaS route is invisible to the Gearbox meter.
- A `PostToolUse` hook that auto-appends ledger rows is the P1 way to make rows
  `enforced`-grade; until then every row this host writes is `enforced: false`
  (model-chosen). Hook design needs the Worf gate (hook escalation, permission spread).
