# Gearbox Off Hermes — Running the Gaia Loop From Any Harness

**Why this exists:** the Gaia loop (route → delegate → ledger → budget) was born inside
Hermes Agent. Associates who use a different harness — Claude Code, Pi, Codex, ChatGPT
desktop, OpenCode, Goose, or an unspecified one — can still run the same loop against the
same single source: one catalog, one skill library, one ledger, one meter. This directory
is how.

**Status (2026-12-09):** the shared substrate below is built and locally verified
(contract tests + a full stdio `initialize → verify → route → ledger_append` loop, 57/57
repo tests green). Per-host *installs* into live client configs are NOT done — each is
its own Worf-gated phase (`docs/gearbox-cross-platform-plan.kirk-v2.md` P1–P3). Nothing
here claims a host works until its install→verify→ledger loop has actually run in that
host.

---

## The one contract (gearbox/0.1)

`src/contract.js` is the single source of truth. Everything fails closed.

| Piece | What it is |
|---|---|
| `CONTRACT_VERSION` `gearbox/0.1` | Version handshake — a caller speaking anything else is rejected, never guessed-at |
| Client allowlist | `contract/clients.json` — a ledger row may only name a listed client; unknown client ⇒ reject |
| Ledger v2 (additive) | v1 rows + `client`, `agent`, `enforced`, `cost_basis`, `contract_version`, `schema_version`. History stays readable — nothing rewrites existing lines |
| Scrubber | Secret-shaped `task` text (Bearer/JWT/PAT/API-key/private-key/env-assignment…) ⇒ the append is **rejected**, never redacted-and-written; hits report pattern names, never the text |
| Unknown ≠ zero | `cost_usd` absent ⇒ `cost_basis: "unknown"`, never 0 |
| `enforced` | `true` only with hook provenance (the Hermes delegation hook); the model-invoked MCP path is always `false` |
| Read-in-place | Catalog/skills snapshots are read where they live under the 0600 guard — copying them into a host config dir breaks the guard and forks the library |

## The two surfaces (no per-host code)

1. **MCP server (stdio):** `node src/mcp.js` — JSON-RPC 2.0, newline-delimited.
   Tools: `gearbox.route`, `gearbox.skills_list`, `gearbox.skills_get`,
   `gearbox.budget_status`, `gearbox.verify`, `gearbox.ledger_append`.
   **Tier 2 `gearbox.delegate` does not exist** (D4 undecided) — unknown tools are refused.
2. **CLI one-shot:** `node src/mcp.js gearbox.route --json '{"task_class":"pm_triage"}'`
   — same handlers in-process. Any harness with shell access can use this; it is the
   intended path for thin extensions (e.g. a Pi extension) and for harnesses with no MCP
   support at all.

Environment (both surfaces): `GEARBOX_BUDGET_DIR` (default `~/.hermes/workforce-budget`),
`GEARBOX_LEDGER_PATH`, `GEARBOX_CLIENT` (your client id from `contract/clients.json`),
`GEARBOX_CLIENTS_FILE`.

## EnMaaS registration gate (required before activation)

Gearbox does not activate for an unregistered Associate. `./scripts/install.sh` hard-gates
on it; `node src/mcp.js gearbox.verify` reports it from any harness.

1. Register: **https://harness-configs-b6ab21.pages.redhat.com/** → Atlas onboarding flow
   (corporate VPN required). That page also carries the tested EnMaaS client configs.
2. Store the key: `security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY`
   (or export `ENMAAS_API_KEY`). Presence is the only locally verifiable signal — Gearbox
   tooling never reads or logs the value. macOS keychain only; no Windows/Linux claim.

## What "routing" honestly means off Hermes (kirk-v2 §4)

- **`gearbox.route` is advisory.** Gearbox recommends model + LoE + skills; it cannot
  switch the model your host is already running as its own session.
- **The $300-family meter sees EnMaaS-routed spend only.** Host-side spend (your host's
  own plan/subscription) is invisible to it. `budget_status` says so on every call.
- **Ledger completeness is best-effort off Hermes.** Rows land when the host's model
  chooses to call `ledger_append` (`enforced: false`), so coverage — not "exact
  reconciliation" — is the convergence metric (P4).
- **Not promised:** model switching of the host's session, total-spend control across
  hosts, background autonomy, cross-session memory, scheduled work outside Hermes,
  Windows/Linux keychain, ChatGPT **web** Chat (remote-only, plan-gated; hosted endpoint
  is parked).

## Verified availability (evidence, not vibes)

| Thing | Status |
|---|---|
| `src/mcp.js` + `src/contract.js` + registration gate | **[V]** built this pass; 57/57 repo tests incl. 15 negative contract fixtures + real-stdio end-to-end loop (temp budget dir) |
| EnMaaS harness-configs page | **[V]** live, HTTP 200 from the corporate network 2026-12-09; tested client recipes for Claude Code / Pi / Codex / ChatGPT desktop / OpenCode / Goose |
| Claude Code | **[V]** installed locally; EnMaaS recipe **[R]** harness-configs claude-code page (fetched 2026-12-09) — see `claude-code.md`. Gearbox MCP install into live `~/.claude`: **not done** (P1) |
| Codex CLI | **[V]** installed locally; recipe **[R]** harness-configs codex page. Gearbox wiring: **not done** (P2) |
| Pi | **[V]** NOT installed locally; recipe **[R]** harness-configs pi page (repo: earendil-works/pi — note: kirk-v2's D1 assumed badlogic/pi-mono; correct before P3) |
| ChatGPT desktop (macOS) | recipe **[R]** harness-configs chatgpt-desktop page. Whether Chat mode can call a local STDIO tool: **unknown** (P2 spike decides; until then Chat is out of scope) |
| OpenCode / Goose | recipes **[R]** harness-configs pages. Gearbox wiring: **not done** |
| GES (GenUI) MCP surface | **[V]** exists in `~/project-gaia` (`gaia/ges/mcp_surface.py` + validator + renderer, branches ges/p0-contract..p3-composition, Worf-gated P0–P4). It is MCP by construction, so any MCP-capable host reaches it the same way as Hermes; **not yet exercised from a non-Hermes host** (P4 convergence) |
| Brid (Associate, harness unspecified) | **unverified by design** — see `brid.md`. No availability claim is made about her harness |

## Per-host cards

- [`claude-code.md`](claude-code.md) — Phase-1 recipe (grounded in the verified harness-configs page)
- [`brid.md`](brid.md) — the Associate-off-Hermes path for an unspecified harness

Other hosts: register with EnMaaS (gate above), clone this repo, then either add
`node src/mcp.js` as a stdio MCP server in your host's MCP settings, or shell out to the
CLI. Run `gearbox.verify` first; if your host is not in `contract/clients.json`, that is
a deliberate decision to add — not a self-service edit.
