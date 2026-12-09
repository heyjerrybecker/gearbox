# GES P0 Sub-Agent Specs — ges-contract & ges-renderer

**Authors:** Tribble (org design) + O'Brien (ops/persistence) · **Input:** `docs/gaia-ges-plan.md` (Kirk v2) §6 P0, §7 Tribble wiring
**Status:** SPEC ONLY — no bots created, no code written. **Gate:** Worf PASS required before creation/commit.
**Team:** Gaia → `gaia-orchestrator` (QA #1). QA #2: Worf (security) for both; Scotty-CTO co-sign on the renderer ADR input.

Evidence labels per the plan: **[V]** verified · **[R]** read in source · **[A]** assumption/recommendation · **[?]** unknown.

---

## Shared frame (both agents)

- **Project:** Gaia Generative Experience Service (GES), phase P0 "Ground & Contract" — $0 cap, size S, max 2 concurrent agents, one delegation level, Worf PASS before any commit, ledger entry per subtask [R: plan §6].
- **P0 deliverables being staffed:** (1) validate the §4 Experience Contract v0.1 schema (currently untested — the validation run was blocked and never executed [R: plan §4]); (2) golden positive spec + ≥12 negative fixtures; (3) a fixed, audited renderer bundle stub shipped as the `ui://` resource, plus the Python-server `ui://` spike/ADR input [R: plan §6].
- **Invariants both agents enforce:** I1 (no LLM-authored markup — only schema-valid specs), I2 (permissions/scope at validation), I3 (read-only v0.1), I4 (reproducibility fields), I7 (no secrets in logs, $ caps) [R: plan §3].
- **Persistence:** both are **persistent** working agents on the Gaia team. Justification per fleet-plan rules: each holds context that pays off across ≥3 tasks (contract knowledge across P1–P3; renderer/bricks context across P1–P6), and each owns a bounded recurring domain. No retire/delete actions. Neither spawns persistent children; they may use ephemeral one-shot sub-agents (e.g., "generate fixture X") only via `gaia-orchestrator`.
- **Compass skills convention:** each agent checks `~/.hermes/workforce-budget/live-skills.json` at task start, loads the actual source `SKILL.md` at its `path`, and records `skills_checked` / `skills_used` in `~/.hermes/workforce-budget/ledger.jsonl` [R: skills/compass-skills/SKILL.md]. Catalog hits at the time of writing are a signal, not installation [V: snapshot read this session].

---

## Agent 1: `ges-contract`

### What it is
The persistent owner of the GES **Experience Contract** — the `ExperienceSpec` / `ComponentDef` / `DataRef` / `InteractionDef` / `LifecycleDef` / `ExperienceProfile` / `CompositionResult` type family [R: plan §4] — as JSON Schema 2020-12 artifacts plus the deterministic validator that enforces it. It is the boundary between "the LLM produced something" and "Gaia accepted something." The LLM never talks to the renderer; it talks to this contract.

### What it does (P0 scope)
1. **Validate the §4 DESIGN PROPOSAL** — machine-validate the schema draft against JSON Schema 2020-12 (the run Kirk was blocked on). Fix structural defects found; log each change.
2. **Author the schema files** — `additionalProperties:false` everywhere; closed enums for bricks and actions; `props` scalars-only; every binding must resolve to a declared `DataRef`; `shared` lifecycle requires an ACL; `spec_version: "ges/0.1"` enforced exactly; reproducibility fields (`query_hash`, `as_of`, `row_scope_ref`) required on every `DataRef` [R: plan §4].
3. **Build the validator harness** — deterministic, no LLM in the loop. Validation includes I2 scope checks: cross-scope references rejected at validation time.
4. **Golden positive fixture** — 1 complete validating spec (the Trend Investigation pattern shape is a sensible candidate [A]).
5. **Negative fixtures, ≥12, each must be REJECTED:** unknown brick (e.g. `iframe`); raw `html`/`script` key anywhere; `<script>`/`javascript:` payload in string props; write action; `shared` without ACL; `DataRef` missing scope; binding to undeclared `ref_id`; cross-scope ref; oversize spec; duplicate ids; wrong `spec_version`; extra properties [R: plan §6 acceptance list].
6. **Handoff artifacts for P1:** the validated schema + fixture set become the input `ges-renderer` and (P3) `ges-composer` build against; also the source for the brick contract sheets (allowed bindings, required fields, max data size, a11y contract per brick [R: plan §5]) — sheets drafted in P0 only if $/time remain within the S cap [A].

Out of scope for P0: the 8 brick implementations, InsightCard merge (P1), any renderer code, composition logic.

### Key Compass skills
From the live catalog snapshot [V, read this session; entries are duplicated in the snapshot — dedupe by name]:
- **`ixd-firefly-ai-first-ux-design`** — contract ergonomics: the schema is the authoring surface agents write against; UX-of-the-API matters for the P3 repair-loop success rate [A].
- **`ixd-firefly-ai-first-ux-research`** — only if fixture design needs grounding in how analysts actually frame trend-investigation intents [A, optional].
- **`compass-platform`** — meta-skill: live catalog/price lookups and ledger discipline for its own subtasks.
- Marginal: **`backstage`**, **mcp-tagged entry** — relevant later (P2 tool surface), not P0 [A].

### Proposed model + LoE
- **Model: GLM medium tier** (e.g., GLM-4.7-class) — schema authoring and fixture enumeration are structured-output work; the hard part (threat enumeration) is enumerated in the plan already. Router Agent may substitute per `model_loe_matrix` [A; routing package still not received, plan §10 D6].
- **LoE: Medium reasoning, persistent context.** High reasoning reserved for the negative-fixture threat pass and the cross-scope validation rules.
- **Cost posture:** $0 cap means local/free-tier execution only; any paid call must be logged and is presumptively out of scope [A per plan §6].

### Acceptance & gates
- **Done when:** 1 positive golden spec validates; all ≥12 negative fixtures rejected with machine-checkable failure reasons; schema passes a 2020-12 meta-schema check; `scope_violations` = 0 in its ledger entries.
- **QA #1:** `gaia-orchestrator` re-runs the harness from a clean checkout. **QA #2 / hard gate: Worf spec-injection threat model PASS** — Worf attempts to author a spec that validates but smuggles markup/escapes scope; any success is a FAIL back through `/loop` (max 3 iterations, then escalate to Jerry).

---

## Agent 2: `ges-renderer`

### What it is
The persistent owner of the **single fixed, audited renderer bundle** that Gaia ships as the `ui://` resource under MCP Apps. Per the plan's key design move: MCP Apps wants HTML, GES forbids LLM-authored HTML — so the renderer is human/agent-authored ONCE, audited, and never regenerated; the validated `render_spec` is data passed into it. The iframe sandbox protects the host from Gaia; the renderer's discipline protects the user from the spec [R: plan §0].

### What it does (P0 scope — stub only, no full bricks)
1. **Renderer bundle stub** — a fixed skeleton (structure, CSP header policy, `postMessage`/JSON-RPC channel scaffold to the host, `render_spec` ingestion entry point) with **no brick implementations yet**. Stub must already encode the non-negotiables: text-node rendering only, no `innerHTML` anywhere in the codebase, no external origins, no network calls except host-mediated `tools/call`, strict CSP [R: plan §6 P1 constraints, pulled forward as stub invariants so P1 builds on audited bone structure].
2. **Python-server `ui://` spike** — determine whether the Gaia Python MCP server can serve an `ui://` resource directly, or whether a Node shim is required (the plan flags the Python SDK as unverified [?; plan §0]). Spike output is a written finding, not committed infra.
3. **ADR input** — feed the spike result + stub constraints to the renderer ADR (delivery order: MCP Apps `ui://` → `render_spec` JSON → gated `render_url`; local viewer as interim) [R: plan §0, D3/D4 remain open decisions — this agent informs, does not decide].
4. **Golden-render harness scaffold** — the P1 acceptance test shape ("golden-render per brick × pattern"; "hostile strings render inert in every field") stubbed with one trivial placeholder component so P1's `ges-renderer` work starts with the harness, not from zero [A].

Out of scope for P0: the 8 read-only bricks, a11y conformance (Iris gate arrives in P1), any `render_url` hosting, the local viewer beyond a design note.

### Key Compass skills
From the live catalog snapshot [V]:
- **`ixd-firefly-ai-first-ux-design`** — primary: a11y contract, visual hierarchy, and rendering ergonomics for the brick system it will build in P1.
- **`ixd-firefly-ai-first-ux-research`** — secondary: grounding dense-analytics rendering choices (the plan's R5 caveat — personalization research is weak on analytical views [R: plan §0]).
- **mcp-tagged catalog entry** — the MCP Apps surface (`_meta.ui.resourceUri`, `csp`, `permissions`, postMessage JSON-RPC) is this agent's delivery substrate; read the actual spec `specification/2026-01-26/apps.mdx` rather than trusting the catalog excerpt [R/A: plan §0 flags it as not-read-in-full].
- **`compass-platform`** — ledger/catalog discipline.

### Proposed model + LoE
- **Model: GLM medium tier, front-end-capable** for the stub and harness; the spike portion is investigation (read MCP Apps spec, probe Python SDK) and suits a cheaper/standard tier — Router Agent may split the two subtasks across models [A].
- **LoE: Medium.** The audit-sensitive constraints (no `innerHTML`, CSP, sandbox posture) are enumerated; the risk is omission, not reasoning depth, so the gate is Worf review rather than more thinking budget [A].
- **Cost posture:** $0 cap; the spike reads docs/specs only, no paid API use [A].

### Acceptance & gates
- **Done when:** stub bundle committed with CSP policy + postMessage scaffold + zero `innerHTML`/`eval`/external-origin references (grep-verified); spike finding written with evidence; ADR input delivered; harness scaffold runs the one placeholder golden-render green.
- **QA #1:** `gaia-orchestrator` runs the grep checks + harness from clean checkout. **QA #2: Worf PASS (XSS/CSP posture of the stub)** + Scotty-CTO co-sign on the spike finding before it becomes the ADR [A: mirrors plan's P1 gate pulled forward in weakened, stub-appropriate form].

---

## Open items for the creators (Tribble + O'Brien, before bot-factory execution)

- **D6:** model/LoE above are proposals; Router Agent's routing package was never received — replace before assignment [R: plan §10].
- **Org-chart entries** (Phase 1 `workforce-budget/org-chart.json`, fleet plan) pending this spec's Worf PASS: both agents registered under Gaia team, persistent, QA chain `gaia-orchestrator` → Worf.
- **Naming collision check:** plan §7 proposes these same two names for the P1+ persistent fleet; these specs deliberately adopt them so P0→P1 is one agent's context arc, not a handoff [A — flag for Tribble to confirm].
- **gaia-orchestrator existence is [?]** (plan §7). If it does not exist at execution time, QA #1 falls back to O'Brien with the same acceptance criteria; do not self-QA [A].
