# goose wiring (user-level install, used by this trace)

The goose install is user-level by design (fresh machine, vendor-standard paths):
- ~/.config/goose/custom_providers/custom_enmaas.json — engine "openai", full base_url (…/v1/chat/completions), api_key_env CUSTOM_ENMAAS_API_KEY
- ~/.config/goose/config.yaml — GOOSE defaults custom_enmaas/rits/zai-org/glm-5-3 + extensions.gearbox (stdio MCP → src/mcp.js, GEARBOX_CLIENT=goose)

Run-time env (never on disk in this repo):
  CUSTOM_ENMAAS_API_KEY=$(security find-generic-password -a $USER -s enmaas-api-key -w)

Command: goose run -t "<brief>" (GOOSE_PROVIDER/GOOSE_MODEL envs pin provider/model).
Rollback: delete ~/.config/goose/{config.yaml,custom_providers/custom_enmaas.json} — goose was not configured before this work.
