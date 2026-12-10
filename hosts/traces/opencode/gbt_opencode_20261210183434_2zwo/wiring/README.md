# opencode wiring (this trace only)

- OPENCODE_CONFIG_DIR=/Users/jbecker/gearbox/hosts/traces/opencode/gbt_opencode_20261210183434_2zwo/wiring/opencode-config with --standalone (private server; harness-configs documented clean-room)
- zai/glm-5.3 → rits/zai-org/glm-5-3 via EnMaaS (key from ENMAAS_API_KEY env, never on disk)
- gearbox MCP server: GEARBOX_CLIENT=opencode
- Permission pinning (t_896eb435, deny-first): catch-all deny first, then allowlists for
  reads/writes inside THIS trace's job dir (/Users/jbecker/gearbox/hosts/traces/opencode/gbt_opencode_20261210183434_2zwo), glob/grep, and the gearbox MCP
  tools only. Policies hard-deny shell, web, subagents, skills, questions, Code Mode,
  every other provider, and every other MCP server. Sessions run WITHOUT --auto
  (the pinned config is the boundary, not the flag).

User-scope install (real install story):
```
opencode mcp add gearbox --global --env GEARBOX_CLIENT=opencode --env GEARBOX_BUDGET_DIR=/Users/jbecker/.hermes/workforce-budget -- node /Users/jbecker/gearbox/src/mcp.js
```
Rollback: `opencode mcp remove gearbox --global`.
