# Pi — Gearbox Host Card (P2/P3)

**Status: VERIFIED [V 2026-12-10] — canonical factory trace PASS: `hosts/traces/pi/gbt_pi_20261210173334_r4fi/`** (worker → machine gate FAIL on the seeded gap → review REVISE → 1 revision → machine+review PASS; 8 shared-ledger rows: 4 model-written `enforced:false` via the gearbox CLI from *inside* pi sessions, 4 factory-wrapped `enforced:true`; budget guarded 3×).
Reproduce: `node src/factory.js trace --harness pi` (export `ENMAAS_API_KEY` from the keychain first).
Identity confirmed per kirk-v2 D1: **earendil-works/pi** (`@earendil-works/pi-coding-agent`,
v1.9.0, npm) — not badlogic/pi-mono.

## What is live on this machine [V 2026-12-10]

- `pi 1.9.0` installed via `npm install -g --ignore-scripts @earendil-works/pi-coding-agent`
  (open source, no paid sub) — rollback: `npm rm -g @earendil-works/pi-coding-agent`.
- EnMaaS routing per the harness-configs pi recipe, **per-trace clean-room** via
  `--agent-dir` (the factory writes `wiring/pi-agent/{auth.json,models.json}`):
  providers `openai`/`anthropic`/`enmaas` all pointed at the gateway; the key rule is
  `"key": "!printenv ENMAAS_API_KEY"` — **the EnMaaS key never lands on disk**; the
  factory exports it from the macOS keychain at launch.
- Smoke test [V]: `pi -p --mode json --model rits/zai-org/glm-5-3 "Reply exactly OK"` →
  "OK", usage `{input 2049, output 3, cacheRead 1024}`, provider enmaas, ~2.8s.

## How the factory drives it (read this before running)

- Worker/reviewer sessions: `pi -p --mode json --model rits/zai-org/glm-5-3
  --agent-dir <wiring>/pi-agent "<brief>"` — print/JSON mode, no TUI.
- **Pi has no MCP client today.** The factory's gearbox access for/pi runs through the
  **CLI one-shot surface** (`node src/mcp.js <tool> --client pi`) — hosts/README surface
  #2, built for exactly this. The briefs carry `toolsNote` with the exact CLI lines.
  Kirk's planned TS extension (pi.registerTool) remains an option [A], not built —
  Pi extensions run with FULL system permissions (kirk-v2 R2) and the CLI path needed
  zero new code.
- User-level recipe files (`~/.pi/agent/{auth.json,models.json}`, 0600) are ALSO
  installed — same content, so an interactive `pi` session reaches EnMaaS the same way.

## Honest limits specific to this host

- Cost observation comes from pi's reported token usage × GLM list prices
  (`cost_basis: estimated`). Pi's own recipe sets its internal cost display to 0 —
  that is display metadata, not a price claim.
- GLM 5.3 is text-only; sampling penalties pinned at 0 per the recipe (penalties can
  make GLM drift into Chinese).
- Not promised: native MCP, hook-provenance rows (no pi hook exists — factory-wrapped
  `enforced:true` rows carry the provenance here), background autonomy.
