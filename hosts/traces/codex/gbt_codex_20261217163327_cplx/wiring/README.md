# codex wiring (this trace only)

- Clean-room CODEX_HOME: /Users/jbecker/gearbox/hosts/traces/codex/gbt_codex_20261217163327_cplx/wiring/codex-home (generated config.toml: enmaas provider + gearbox MCP + trusted job dirs)
- `codex exec - --skip-git-repo-check --ephemeral --json -s workspace-write -C <cwd>` with stdin = brief
- Session model: rits/zai-org/glm-5-3, reasoning low

User-scope install (real install story — also wires ChatGPT desktop Codex mode, shared config.toml):

```
codex mcp add gearbox --env GEARBOX_CLIENT=codex --env GEARBOX_BUDGET_DIR=/Users/jbecker/.hermes/workforce-budget -- node /Users/jbecker/gearbox/src/mcp.js
```

Rollback: `codex mcp remove gearbox`.
