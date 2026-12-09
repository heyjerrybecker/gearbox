# Brid — Associate Off Hermes (unspecified harness)

**Who:** an Associate who is not on Hermes Agent and uses a harness we have not
identified. **No claim is made about her harness's capabilities.** This card is the
harness-agnostic path Jerry asked for on 2026-12-09: whatever she runs, if it can do
either of two things, she can run the Gaia loop.

## Step 0 — EnMaaS registration gate (hard requirement)

1. Register at **https://harness-configs-b6ab21.pages.redhat.com/** — it links the Atlas
   onboarding flow that issues the key (corporate VPN required) and carries tested
   client configs for Claude Code, Pi, Codex, ChatGPT desktop, OpenCode, and Goose. If
   her harness is one of those, start from its recipe page.
2. Store the key: `security add-generic-password -s enmaas-api-key -a $USER -w
   YOUR_ENMAAS_KEY` (macOS) or export `ENMAAS_API_KEY`. Gearbox checks presence only and
   never reads or logs the value.
3. `node gearbox/src/mcp.js gearbox.verify` — the `enmaas_registration` check must say
   registered before anything else.

## Path A — her harness speaks MCP (many do)

Add the Gearbox server as a stdio MCP server in her harness's MCP settings:

- command: `node`
- args: `/path/to/gearbox/src/mcp.js`
- env: `GEARBOX_BUDGET_DIR` (her budget dir), `GEARBOX_CLIENT=brid`

She gets `gearbox.route` (advisory model+LoE+skills), `gearbox.skills_list/get`
(Compass), `gearbox.budget_status`, `gearbox.verify`, `gearbox.ledger_append` (scrubbed,
`enforced:false`).

## Path B — her harness has shell access only

One-shot CLI, same contract:

```
node /path/to/gearbox/src/mcp.js gearbox.route --json '{"task_class":"pm_triage"}'
node /path/to/gearbox/src/mcp.js gearbox.verify
node /path/to/gearbox/src/mcp.js gearbox.ledger_append --json '{"task":"label","task_class":"pm_triage"}'
```

## Path C — her harness is none of the above

Then the honest answer is: Gearbox cannot reach it yet. The fallback is the GitHub Pages
experience (heyjerrybecker.github.io/gearbox) for visibility without write access, and a
follow-up decision to add her harness to `contract/clients.json` once its extension
surface is known. Do not guess a config format for an unverified harness.

## GenUI / Gaia loop from her harness

The GES (Gaia Generative Experience Service) is MCP by construction
(`gaia/ges/mcp_surface.py` in project-gaia): `gaia.query`, `gaia.create_experience`,
`explore`, principal-scoped with entitlements. Any MCP-capable host reaches it the same
way Hermes does — but it has **not yet been exercised from a non-Hermes host**; that
proof is the P4 convergence phase. Until then: reachable-in-principle, verified-in-Hermes,
unverified-in-Brid's-harness.

## Identity and history (preserved by design)

Brid's rows carry `client: "brid"` and her agent label; profile IDs, org-chart ids, and
the existing ledger history are never renamed or rewritten. Her identity on the shared
ledger is the `client`+`agent` pair — the same convention every host uses.

## If her harness turns out to be one we know

Swap in the matching host card (`claude-code.md` today; Pi / Codex / ChatGPT desktop
cards arrive with their Worf-gated phases) and update `contract/clients.json` only if
the client id needs to change.
