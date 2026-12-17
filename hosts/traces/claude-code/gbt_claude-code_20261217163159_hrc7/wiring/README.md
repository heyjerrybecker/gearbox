# claude-code wiring (this trace only)

- MCP: `--mcp-config /Users/jbecker/gearbox/hosts/traces/claude-code/gbt_claude-code_20261217163159_hrc7/wiring/mcp.json` (server: gearbox core, GEARBOX_CLIENT=claude-code)
- Hook: `--settings /Users/jbecker/gearbox/hosts/traces/claude-code/gbt_claude-code_20261217163159_hrc7/wiring/settings-with-hook.json` · PostToolUse(Write|Edit) → enforced:true ledger rows
- Session model: claude-haiku-5-5 (pinned for cost discipline; route results stay advisory)
- EnMaaS routing: the machine's global ~/.claude/settings.json (ANTHROPIC_BASE_URL) — not touched by the factory

User-scope install (the real install story):

```
claude mcp add gearbox --scope user --env GEARBOX_CLIENT=claude-code --env GEARBOX_BUDGET_DIR=/Users/jbecker/.hermes/workforce-budget -- node /Users/jbecker/gearbox/src/mcp.js
```

Rollback: `claude mcp remove gearbox --scope user`.
