# Goose — Gearbox Host Card (P3)

**Status: VERIFIED [V 2026-12-10] — canonical factory trace PASS: `hosts/traces/goose/gbt_goose_20261210173939_sqsj/`** (worker → machine gate FAIL on the seeded gap → review REVISE → 1 revision → machine+review PASS; 8 shared-ledger rows: 4 model-written `enforced:false` through goose's gearbox MCP extension, 4 factory-wrapped `enforced:true`; budget guarded 3×; goose-carried cost rows are `cost_basis: unknown` — v1.62 prints no token telemetry, unknown ≠ zero).
Reproduce: `node src/factory.js trace --harness goose` (export `CUSTOM_ENMAAS_API_KEY` first).
Binary: `goose` 1.62 (homebrew **block-goose-cli** — the AI agent; the old
`block/goose/goose` tap is GONE (repo 404 [V 2026-12-10]) and `brew install goose`
installs a database-migration tool — do not confuse them).

## What is live on this machine [V 2026-12-10]

- `~/.config/goose/custom_providers/custom_enmaas.json` — **in goose 1.62's CURRENT
  schema**: `engine: "openai"` + FULL `base_url` ending in `/v1/chat/completions`.
  The older harness-configs shape (`api_type` + `base_path`) is REJECTED by 1.62 as an
  unknown provider [V, learned live] — recorded here because the recipe page predates
  the 1.62 schema.
- Provider file contains no secret: `api_key_env: CUSTOM_ENMAAS_API_KEY`; the factory
  exports the key from the macOS keychain at launch.
- `~/.config/goose/config.yaml` — defaults `custom_enmaas` / `rits/zai-org/glm-5-3`,
  plus the **gearbox stdio MCP under `extensions.gearbox`**
  (`GEARBOX_CLIENT=goose`). Goose was not configured before this work — these two
  files ARE the install. Rollback: delete both.
- Smoke test [V]: `CUSTOM_ENMAAS_API_KEY=… GOOSE_PROVIDER=custom_enmaas
  GOOSE_MODEL=rits/zai-org/glm-5-3 goose run -t "Reply with exactly: OK"` → "OK".

## How the factory drives it

`goose run -t "<brief>"` with `GOOSE_PROVIDER`/`GOOSE_MODEL` env pins; worker output is
plain text after the ASCII banner (the adapter strips it).

## Honest limits specific to this host

- **`goose run` prints no token/cost telemetry in 1.62** → this harness's rows carry
  `cost_basis: "unknown"` (unknown ≠ zero), stated in every goose trace.
- MCP tool naming inside goose sessions is whatever goose's client surfaces
  (`gearbox_route`-style); the briefs instruct "use the matching tool from your list".
- Not promised: goose keyring storage for the key (that needs the interactive
  `goose configure`; env-supplied key is the non-interactive path), background autonomy.
