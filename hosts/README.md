# Gearbox Off Hermes — Running the Gaia Loop From Any Harness

**Why this exists:** the Gaia loop (route → delegate → ledger → budget) was born inside
Hermes Agent. Associates who use a different harness — Claude Code, Pi, Codex, ChatGPT
desktop, OpenCode, Goose, or an unspecified one — can still run the same loop against
the same single source: one catalog, one skill library, one ledger, one meter. This
directory is how.

**Status (2026-12-10):** the **full factory is LIVE** — every headless harness has a
passing reproducible trace (implementation → independent review → revision → ledger),
run by that harness's own workers and reviewers under the shared contract. Nothing here
claims a host works until its own trace runs there, and the two GUI-pending legs are
marked exactly that (chatgpt-desktop GUI, Brid's unknown harness).

---

## Quickstart — clone to robots moving in under 5 minutes

**You need:** a Mac, Node ≥ 18 (`node --version`), and an EnMaaS key. No Hermes,
no paid subscriptions beyond EnMaaS. Every line below is copy-paste — that's the
whole promise. Cost honesty up front: a full trace costs about **$0.02 estimated**
per harness (measured tokens × published list prices, `cost_basis: estimated`),
except goose, which prints no telemetry and is honestly recorded as
`cost_basis: unknown` — unknown ≠ zero. Source of record:
`~/.hermes/workforce-budget/value-curves.json` (schema `value-curves/1`; picks
require ≥ 3 graded receipts at quality ≥ 8/10 — until then nothing is "cheapest").

**Step 0 — same for every harness (once):**

```bash
git clone https://github.com/heyjerrybecker/gearbox.git ~/gearbox && cd ~/gearbox
security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY   # never paste the real key in chat
./scripts/install.sh                                                          # asks one question, Enter = Scotty
node src/mcp.js gearbox.verify --client <harness-id>                           # green = your key is registered
```

**Step 1 — pick your harness. Install its CLI (if missing) and wire gearbox:**

```bash
# Claude Code
npm install -g @anthropic-ai/claude-code
claude mcp add gearbox --scope user \
  --env GEARBOX_CLIENT=claude-code \
  --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget \
  -- node $HOME/gearbox/src/mcp.js

# Codex CLI
brew install codex
codex mcp add gearbox \
  --env GEARBOX_CLIENT=codex \
  --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget \
  -- node $HOME/gearbox/src/mcp.js

# Pi
npm install -g --ignore-scripts @earendil-works/pi-coding-agent
# Pi has no MCP client — it talks to gearbox through the CLI one-shot surface:
#   node src/mcp.js gearbox.route --json '{"task_class":"pm_triage"}' --client pi
export ENMAAS_API_KEY="$(security find-generic-password -s enmaas-api-key -a $USER -w)"

# OpenCode
npm install -g @opencode/cli
opencode mcp add gearbox --global \
  --env GEARBOX_CLIENT=opencode \
  --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget \
  -- node $HOME/gearbox/src/mcp.js

# Goose  (brew install goose is a DATABASE TOOL — the agent is this:)
brew install block-goose-cli
# goose has no `mcp add` subcommand; the trace wires its own clean-room config
# (~/.config/goose/custom_providers/custom_enmaas.json + config.yaml). To use it
# interactively, copy those two files from a trace's wiring dir.
export CUSTOM_ENMAAS_API_KEY="$(security find-generic-password -s enmaas-api-key -a $USER -w)"
```

Rollback for each is one line: `claude mcp remove gearbox --scope user`,
`codex mcp remove gearbox`, `opencode mcp remove gearbox --global`, delete the
two goose config files, `npm rm -g <package>`. Nothing else is touched.

**Step 2 — see robots move (your harness's own workers + reviewers + ledger):**

```bash
cd ~/gearbox
node src/factory.js trace --harness claude-code    # or codex | pi | opencode | goose
node src/factory.js status                          # what is proven, per harness
```

The trace spawns a real worker session *in your harness*, a machine gate, an
independent reviewer, and up to 3 revisions — every step lands on the shared
ledger. When it prints `verdict: PASS`, look in `hosts/traces/<harness>/<trace-id>/`
(`trace.json`, `trace.md`). Expect PASS on the first run; if anything blocks
(missing key, budget guard `BLOCKED_BUDGET`), the error names the exact fix.

Notes, so nothing surprises you:
- The trace is a *designed* compliance demo: the worker brief deliberately omits
  one requirement so the review→revision leg runs for real (`seeded_gap_note`).
- Traces are capped at `$0.50` each by the budget guard and billed through
  EnMaaS; the value-curves receipts above are where those rows land.
- Repo discipline: Gearbox lives at `~/gearbox`; Gaia stays at
  `~/project-gaia`. Never merge the two directories.

---

## The Factory — robot arms + QA conveyor (`src/factory.js`)

This is the piece Kendall's PR #2 asked about: *where is the worker-launching and
review-gate integration configured, without Hermes?* One engine, six adapters:

```
node src/factory.js trace --harness claude-code   # or codex | pi | opencode | goose
node src/factory.js status                        # live harness matrix + last traces
node src/factory.js jobs                          # the job + its full checklist
```

One command runs the whole conveyor:

1. `gearbox.verify` as that harness's client id (through the same MCP core)
2. **budget guard** — registration + monthly cap + per-trace cap, re-checked before
   EVERY spawn; refuses with `BLOCKED_BUDGET` (negative-tested live)
3. advisory `gearbox.route` for implement + review classes (decision-vs-actual recorded —
   the host's own model choice always wins; routing is honest advisory)
4. **worker session spawned IN the harness** (`claude -p`, `codex exec`, `pi -p`,
   `opencode --standalone run`, `goose run`) with per-trace clean-room wiring
5. **machine gate** — deterministic fixture probe + the worker's own test suite;
   the LLM reviewer never gets the last word on machine-checkable criteria.
   Runtime pinned (t_3b07a964): the gate spawns the factory's OWN node build
   (`process.execPath`) with EXPLICIT test-file paths — never a bare
   `--test tests/` positional (module-resolved → exit 1 on several builds),
   never a zero-match glob (exit 0 → false pass), inherited test-runner context
   (`NODE_TEST_CONTEXT`) scrubbed so the suite always runs for real, and an
   empty test enumeration fails closed. Any node ≥ 18 can launch the factory.
6. **independent review session** — fresh context, sees only the artifact + the full
   checklist, writes `review/verdict_N.json`; unparseable reviews fail CLOSED
7. revision loop ≤ `--max-reviews` (default 3), then honest `ESCALATE`
8. every step lands on the SHARED ledger — one of three writer classes:
   model-written `enforced:false` (the harness's own session called gearbox in-harness),
   factory-wrapped `enforced:true` (hook provenance), Claude PostToolUse `enforced:true`

The canonical job (`factory_selfcheck`) deliberately omits one acceptance requirement
(the ledger's own unknown≠zero invariant) from the worker brief — stated in every trace
(`seeded_gap_note`) — so the review→revision leg is exercised for real. In the canonical
Claude trace the reviewer PASSed a non-compliant artifact at iteration 2 and the machine
gate forced the fix: the conveyor earns its keep.

**Live evidence (canonical traces, verdict PASS; all five re-verified 2026-12-17, t_4585783d):**

| Harness | Trace | Ledger rows (model/hook) | Loop shape |
|---|---|---|---|
| claude-code | `traces/claude-code/gbt_claude-code_20261217163159_hrc7` | 14 (4/10) | 2 workers, 2 reviews, 1 revision |
| codex | `traces/codex/gbt_codex_20261217163327_cplx` | 8 (4/4) | 2 workers, 2 reviews, 1 revision |
| pi | `traces/pi/gbt_pi_20261217163441_2lso` | 8 (4/4) | 2 workers, 2 reviews, 1 revision |
| opencode | `traces/opencode/gbt_opencode_20261217163539_ds6e` | 8 (4/4) | 2 workers, 2 reviews, 1 revision |
| goose | `traces/goose/gbt_goose_20261217164107_al85` | 7 (3/4) | 2 workers, 2 reviews, 1 revision |
| chatgpt-desktop | config-wired (shared config.toml) | — | human GUI checklist pending (DRAFT) |
| hermes | native since M3.1 | — | in-process |
| brid | unverified by design | — | `brid.md` |

## The one contract (gearbox/0.1)

`src/contract.js` is the single source of truth. Everything fails closed.

| Piece | What it is |
|---|---|
| `CONTRACT_VERSION` `gearbox/0.1` | Version handshake — a caller speaking anything else is rejected, never guessed-at |
| Client allowlist | `contract/clients.json` — a ledger row may only name a listed client; unknown client ⇒ reject |
| Ledger v2 (additive) | v1 rows + `client`, `agent`, `enforced`, `cost_basis`, `contract_version`, `schema_version`. History stays readable — nothing rewrites existing lines |
| Scrubber | Secret-shaped `task` text (Bearer/JWT/PAT/API-key/private-key/env-assignment…) ⇒ the append is **rejected**, never redacted-and-written; hits report pattern names, never the text |
| Unknown ≠ zero | `cost_usd` absent ⇒ `cost_basis: "unknown"`, never 0 |
| `enforced` | `true` only with hook provenance (the Hermes delegation hook OR the factory/hook writers); the model-invoked path is always `false` |
| Read-in-place | Catalog/skills snapshots are read where they live under the 0600 guard — copying them into a host config dir breaks the guard and forks the library |

## The surfaces (same core, no per-host logic)

1. **MCP server (stdio):** `node src/mcp.js` — JSON-RPC 2.0, newline-delimited.
   Tools: `gearbox.route`, `gearbox.skills_list`, `gearbox.skills_get`,
   `gearbox.budget_status`, `gearbox.verify`, `gearbox.ledger_append`.
   **Tier 2 `gearbox.delegate` does not exist** (D4 undecided) — unknown tools are refused.
2. **CLI one-shot:** `node src/mcp.js gearbox.route --json '{"task_class":"pm_triage"}' —client <id>`
   — same handlers in-process. Any harness with shell access can use this; it is the
   path for pi (no native MCP) and codex workers (exec-mode MCP is refused without
   interactive approval — see `hosts/codex.md`).
3. **The factory** (above) — orchestration: the same loop driven in any harness.

Environment (all surfaces): `GEARBOX_BUDGET_DIR` (default `~/.hermes/workforce-budget`),
`GEARBOX_LEDGER_PATH`, `GEARBOX_CLIENT` (your client id from `contract/clients.json`),
`GEARBOX_CLIENTS_FILE`, `GEARBOX_TRACES_ROOT` (traces default to `hosts/traces/`).

## EnMaaS registration gate (required before activation)

Gearbox does not activate for an unregistered Associate. `./scripts/install.sh` hard-gates
on it; `node src/mcp.js gearbox.verify` reports it from any harness; the factory's
budget guard refuses to spawn without it.

1. Register: **https://harness-configs-b6ab21.pages.redhat.com/** → Atlas onboarding flow
   (corporate VPN required). That page also carries the tested EnMaaS client configs.
2. Store the key: `security add-generic-password -s enmaas-api-key -a $USER -w YOUR_ENMAAS_KEY`
   (or export `ENMAAS_API_KEY`). Presence is the only locally verifiable signal — Gearbox
   tooling never reads or logs the value. macOS keychain only; no Windows/Linux claim.

## What "routing" honestly means off Hermes (kirk-v2 §4)

- **`gearbox.route` is advisory.** Gearbox recommends model + LoE + skills; it cannot
  switch the model your host is already running as its own session.
- **The $300-family meter sees EnMaaS-routed spend only.** Host-side spend (a host running
  its own plan/subscription models) is invisible to it. `budget_status` says so on every call.
- **Factory cost rows are estimates** — measured tokens × published list prices
  (`cost_basis: estimated`), or `unknown` where a harness prints no telemetry (goose
  1.62). Unknown ≠ zero, per the contract.
- **Ledger completeness is best-effort off Hermes.** Coverage — not "exact reconciliation" —
  remains the convergence metric (kirk-v2 P4).
- **Not promised:** model switching of the host's session, total-spend control across
  hosts, background autonomy, cross-session memory, scheduled work outside Hermes,
  Windows/Linux keychain, ChatGPT **web** Chat, ChatGPT-desktop **Chat mode** (unproven).

## Per-host cards (status + install story + honest limits)

- [`claude-code.md`](claude-code.md) — VERIFIED, trace PASS, user-scope install, hook rows live
- [`codex.md`](codex.md) — VERIFIED, trace PASS, exec-mode MCP finding documented
- [`pi.md`](pi.md) — VERIFIED, trace PASS, CLI surface, key never on disk
- [`opencode.md`](opencode.md) — VERIFIED, trace PASS, native MCP, clean-room config
- [`goose.md`](goose.md) — VERIFIED, trace PASS, current provider schema documented
- [`chatgpt-desktop.md`](chatgpt-desktop.md) — config-wired, human GUI checklist pending (DRAFT)
- [`brid.md`](brid.md) — the Associate-off-Hermes path for an unspecified harness

Other hosts: register with EnMaaS (gate above), clone this repo, add
`node src/mcp.js` as a stdio MCP server in your host's MCP settings (or shell out to
the CLI), then run `node src/factory.js trace --harness <id>`. If your host is not in
`contract/clients.json`, that is a deliberate decision to add — not a self-service edit.
