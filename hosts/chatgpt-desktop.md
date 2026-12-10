# ChatGPT desktop (macOS) — Gearbox Host Card (P3)

**Status: DRAFT — config-wired [V 2026-12-10], GUI leg deliberately NOT claimed.**
The app cannot be driven headlessly by the factory (it is a GUI). What is real today:

- The desktop app's **Codex mode reads the same `~/.codex/config.toml`** as Codex CLI,
  per the harness-configs chatgpt-desktop page. The user-scope install
  (`codex mcp add gearbox …`) therefore puts the gearbox MCP server into the desktop
  app's Codex surface. Config presence verified [V]; **the app's own UI surface is
  unverified until a human runs the checklist below** — no overclaim.
- **Chat mode calling a local STDIO tool remains UNPROVEN** (kirk-v2 P2 spike,
  still open) and is out of scope for the factory. ChatGPT *web* Chat stays out
  (remote-only, plan-gated; hosted endpoint parked — kirk-v2 §7 R3).
- Codex-side engine behavior (headless install→verify→ledger) is proven separately on
  the Codex CLI trace — see `hosts/codex.md`. This card makes no claim that the
  desktop app itself ran anything.

## Machine-level EnMaaS wiring (predates the factory, recorded for honesty)

The machine's `~/.codex/config.toml` already pins `model_provider = "enmaas"`
(base_url `https://api.enmaas.devshift.net/v1`, keychain-sourced auth) and
`model_catalog_json = ~/.codex/models.json`. The app shares it [R harness-configs].

## Human verification checklist (do this in the app, then this card may flip)

Written per-trace by the factory at `wiring/HUMAN_CHECKLIST.md` — in short:

1. Quit ChatGPT (Cmd-Q), reopen.
2. New **Codex** chat → ask: "Call the gearbox MCP tool gearbox_verify and show its checks."
3. Expect `client identity codex`, contract `gearbox/0.1`, `enmaas_registration registered`.
4. Append one ledger row from the app: task `chatgpt desktop factory trace: codex-mode smoke`,
   `task_id: gbt_chatgpt-desktop_human_1`.
5. Confirm the row in `~/.hermes/workforce-budget/ledger.jsonl`.
6. Then update this card: VERIFIED, with date + initials. Not before.

## Honest limits

- No claims about Chat mode, scheduled/background work in the app, or the desktop app's
  spend accounting. A row written from the desktop's Codex mode is `enforced:false`
  (model-chosen), same as any non-Hermes host.
