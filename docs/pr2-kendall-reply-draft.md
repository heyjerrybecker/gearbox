# FINAL draft — Kendall's PR #2 maintainer-guidance reply (wording final, t_4585783d; Jerry posts; no auto-send)

**Where:** github.com/heyjerrybecker/gearbox PR #2 (starryeyez024:fix/onboarding-completion-status)
**His question:** "Which supported runtime and launch procedure enables that workflow today?
Does it require Hermes, and where is the worker-launching and review-gate integration
configured? A reproducible example showing one task moving through implementation,
independent review, and [revision]…"

---

Hi Kendall — great catch on the staged/verified distinction, and your question was exactly
the right one to pin down. It's now answered in code, not prose:

**The worker-launching and review-gate integration is `src/factory.js` + `src/adapters/*`** (t_a763373c).
It does NOT require Hermes. Hermes runs the Gaia loop natively; for every other harness the
factory drives the same loop from the outside:

```
node src/factory.js trace --harness claude-code   # (or codex | pi | opencode | goose)
```

One command runs: `gearbox.verify` → budget guard → advisory `gearbox.route` →
worker session **spawned headless in that harness** (`claude -p`, `codex exec`, …) →
deterministic machine gate → **independent reviewer session** (fresh context, sees only
the artifact + a checklist; writes `review/verdict_N.json`) → revision loop (max 3) →
every step lands on the shared ledger with `client:<harness>` and one of three writer
classes (model-written `enforced:false`, factory-wrapped `enforced:true`,
Claude's PostToolUse hook `enforced:true`).

Honest details worth knowing before you try it:

- The trace is a *designed* compliance demo: the worker brief deliberately omits one
  acceptance requirement (unknown ≠ zero) so the review→revision leg is real, and the
  machine gate arbitrated one case where the reviewer said PASS on a non-compliant
  artifact. Stated in every trace — `seeded_gap_note` in `trace.json`.
- Claude Code's headless MCP permission rules need the underscore-mangled tool names
  (`mcp__gearbox__gearbox_route`, not the dotted form) or the call is silently denied —
  that one cost us a whole iteration to find.
- Codex runs in a generated clean-room CODEX_HOME (EnMaaS keychain auth + gearbox MCP
  only) — the machine's global config carries ~18 MCP servers whose ambient context
  ran a 203K-input-token bill on a two-word probe.
- Per-harness cards with exactly what is proven vs not: `hosts/<harness>.md`.
  Canonical Claude Code trace: `hosts/traces/claude-code/gbt_claude-code_20261210171829_rt2l/`
  (verdict PASS, 18 ledger rows, ~$0.022).
- **Staged vs provisioned, said plainly (your PR's core distinction, kept):**
  `./scripts/install.sh` behaves differently by host. On a **Hermes** host it
  *provisions* — real `hermes profile` objects (existing ones reused, never
  overwritten), so the fleet is running software from minute one. On any other
  host it *stages* a fleet pack — soul files + wiring notes at
  `~/.gearbox/fleet/<harness>/`, never edited into your host's config behind
  your back. Staged ≠ verified: a card flips to VERIFIED only after that
  harness's own trace runs there, and `hosts/README.md#quickstart` is the
  copy-paste path from `git clone` to that first trace (~$0.02 estimated per
  run; goose honestly `unknown`, unknown ≠ zero).

Your staged-fleet honesty fix is the foundation this builds on — the factory never flips
a card to VERIFIED until that harness's own install→verify→ledger loop has actually run.
More traces landing as each harness finishes its run.
