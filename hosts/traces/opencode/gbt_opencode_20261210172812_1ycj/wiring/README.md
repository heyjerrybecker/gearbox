# opencode wiring (this trace only)

- OPENCODE_CONFIG_DIR=/Users/jbecker/gearbox/hosts/traces/opencode/gbt_opencode_20261210172812_1ycj/wiring/opencode-config with --standalone (private server; harness-configs documented clean-room)
- zai/glm-5.3 → rits/zai-org/glm-5-3 via EnMaaS (key from ENMAAS_API_KEY env, never on disk)
- gearbox MCP server: GEARBOX_CLIENT=opencode

User-scope install (real install story):
```
opencode mcp add gearbox --global --env GEARBOX_CLIENT=opencode --env GEARBOX_BUDGET_DIR=/Users/jbecker/.hermes/workforce-budget -- node /Users/jbecker/gearbox/src/mcp.js
```
Rollback: `opencode mcp remove gearbox --global`.
