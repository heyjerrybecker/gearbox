# EXPORT_CHECKLIST.md — "Are we done yet?" for Gearbox exportable

**Purpose:** stop gold-plating. "Exportable" means these four checks pass, per
`ROUTER_SPEC.md` and `contract/clients.json`. This is the rubric Tribble checks
off **before** running it as a test. All four must be YES for a harness to count
as exportable; a harness with any NO stays DRAFT in `contract/clients.json` —
no partial credit, no ceremony.

---

## The four checks

### 1. Can a new person install? — YES / NO
- `./scripts/install.sh` completes and a **staged fleet pack exists** (fleet
  manifest + rendered SOULs + onboarding artifacts `router-reference-table.json`,
  `skills-activation-map.json`, `fleet-manifest.json` in the budget dir).
- The **EnMaaS registration gate is shown** (blocks activation when no key —
  presence check only).
- **No secrets are logged** anywhere in install output (`scripts/secret_scan.js`
  clean; keychain value never read or printed).

### 2. Can they run a first trace? — YES / NO
- `node src/factory.js trace --harness <name>` exits with a trace directory like
  `hosts/traces/<client>/gbt_<client>_<timestamp>_<id>/` containing `trace.json`,
  `work/`, `review/`, and the **`seeded_gap_note`** stated in the trace (the
  deliberately omitted unknown≠zero requirement that exercises the review→revision leg).

### 3. Does independent human review show up? — YES / NO
- `review/verdict_N.json` files exist from a **fresh-context review session**
  (sees only artifact + checklist), with per-requirement `checks` and findings;
  unparseable reviews fail CLOSED; final verdict PASS.

### 4. Can they see it in the ledger? — YES / NO
- `ledger.jsonl` (default `~/.hermes/workforce-budget/ledger.jsonl`) has rows
  naming the **`client`**, each with an **`enforced`** flag that is honest
  (hook-provenance ⇒ true, model-written ⇒ false) and a **`cost_basis`** that is
  never silently zero (absent cost ⇒ `"unknown"`; estimates ⇒ `"estimated"`).

---

## Honest verified notes per client (as of 2026-12-10 evidence; source: `contract/clients.json` + `hosts/README.md`)

| Client | install→verify→ledger | Notes |
|---|---|---|
| **hermes** | ✅ native | Router/ledger/skills run in-process since M3.1 — native host, nothing to export. |
| **claude-code** | ✅ PASS | Full factory trace `gbt_claude-code_20261210171829_rt2l` (18 rows, 6/12 model/hook); user-scope MCP install live; headless MCP needs underscore-mangled tool names. |
| **codex** | ✅ PASS | Full factory trace `gbt_codex_20261210173543_waqd` (12 rows, 6/6); exec-mode MCP refused without `sandbox=danger-full-access` — workers use the CLI via `--add-dir`. Also wires chatgpt-desktop (shared config.toml). |
| **opencode** | ✅ PASS | Full factory trace `gbt_opencode_20261210172812_1ycj` (8 rows, 4/4); OpenCode v2.5.1, native gearbox MCP under `OPENCODE_CONFIG_DIR` clean room + `--standalone`; deny-first pinned permissions. |
| **goose** | ✅ PASS | Full factory trace `gbt_goose_20261210173939_sqsj` (8 rows, 4/4); block-goose-cli 1.62, custom_enmaas provider in current schema; rows carry `cost_basis:unknown` (no token telemetry in 1.62). |
| **pi** | ✅ PASS | Full factory trace `gbt_pi_20261210173334_r4fi` (8 rows, 4/4); pi 1.9.0; EnMaaS key via `!printenv` (keychain-sourced, never on disk); CLI one-shot surface only (no native MCP). |
| **chatgpt-desktop** | ❌ DRAFT | Config-wired only (shared `~/.codex/config.toml`); GUI leg is a human checklist (`hosts/chatgpt-desktop.md`) — **the app itself has NOT run a trace**; Chat mode unproven. Checks 2–4 unchecked. |
| **brid** | ❌ UNVERIFIED | Harness unknown by design; admitted per Jerry 2026-12-09 unblock so she can run the loop; **no availability claim made**. Checks 1–4 unchecked until her harness is named. |

## Ruling — what "exportable" means and doesn't

- **Exportable = checks 1–4 are YES for that harness, recorded honestly in
  `contract/clients.json` `verified` metadata.** Nothing more (no dashboards, no
  polish passes, no extra hosts).
- The chatgpt-desktop GUI leg and Brid's harness are **explicitly out of scope**
  for "done" — they stay DRAFT/UNVERIFIED and the checklist says so.
- Goose's `cost_basis:unknown` is **honest, not a blocker** — check 4 requires
  cost_basis present and truthful, not token telemetry.
- Checklist is the rubric **before** the test: Tribble marks each box only from
  live evidence (run install, run trace, read verdict, read ledger rows), never
  from this document's table alone.

*Owner: Kirk (rubric) · Executor: Tribble (check-off) · Source of truth:
`ROUTER_SPEC.md` v1.1, `contract/clients.json` (gearbox/0.1), `hosts/README.md`.*
