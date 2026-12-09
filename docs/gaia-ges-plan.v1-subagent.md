> **SUPERSEDED 2026-12-04 (D0, Jerry commit `6900dff`):** `docs/gaia-ges-plan.md` (Kirk v2) is canonical. This v1 is preserved for the salvage record — see the canonical plan's Addendum A for what was folded vs declined.

# Gaia Generative Experience Service (GES) — Product Plan

**Author:** Kirk (picard), Product Manager
**Input:** `docs/gaia-ges-brief.md` (sole source of intent; §8 grounding research verified against public sources, see §0)
**Audience:** Gaia Project Orchestrator (primary), Scotty-CTO (engineering detail owner), QA #1/#2
**Status:** Ready for Project Orchestrator handoff — pending C-Suite routing and Worf gating

---

## §0 — Grounding research (verified before planning, per brief §8)

Claims below were checked against public sources on 2026-12-04. Anything not stated here is *not* verified and must not be asserted downstream.

### OpenUI (`wandb/openui`) — what it actually is
- Natural-language UI description → LLM generates HTML/CSS/JS → live-rendered in browser; conversational iteration; export/convert to React, Svelte, Web Components (github.com/wandb/openui README).
- Model routing via LiteLLM (OpenAI, Anthropic, Groq, Gemini, Ollama, OpenAI-compatible endpoints); React/TS frontend + Python backend; Apache-2.0.
- **Posture:** a prototyping tool — W&B describes it as a way to "test and prototype next generation tooling." It has no enterprise concerns: no permissions model, no data-binding contract, no component-library governance, no lifecycle.
- **Implication for GES:** adopt the *idea* (LLM-authored UI, live render, framework export) but not the *artifact* (arbitrary HTML/JS with unrestricted data). The brief's `DashboardSpec` + controlled renderer is the correct divergence. GES is OpenUI-inspired, OpenUI-independent.

### MCP Apps (SEP-1865, `modelcontextprotocol/ext-apps`)
- Extension to core MCP: tools declare `ui://` resources; host fetches and renders the HTML in a **sandboxed iframe**; bidirectional JSON-RPC communication between UI and host; mandatory iframe sandboxing with auditable communication (modelcontextprotocol.io/seps/1865, github.com/modelcontextprotocol/ext-apps).
- Stable spec version 2026-01-26 exists; host support varies by client (the docs state this explicitly).
- SDK packages: `@modelcontextprotocol/ext-apps` (+ react, server, app-bridge variants); Node 20+.
- **Implication for GES:** the primary delivery path (`embedded interactive UI`) is real and standardized, but host support is uneven → the brief's fallback ladder (`render_url` | `render_spec` client-rendered | MCP Apps) is required, and Gaia must detect host capability at call time or accept a client hint. Which detection mechanism is an engineering decision — Scotty-CTO.

### Research grounding for Experience Profile / Composition Intelligence
- CHI '25 *Generative and Malleable User Interfaces* — evolving, task-driven data models; reuse of components/preferences across tasks.
- 2026 direction *Efficient Personalization of Generative User Interfaces* — learning preferences from limited feedback.
- Per brief §7: these justify the Experience Profile (explicit + behavioral + contextual learning) and the Composition Intelligence Engine. Full citations live in the source threads referenced by the brief; downstream agents should treat the brief's §7 characterization as authoritative for design intent.

---

## 1) Product priorities (ranked)

1. **P0 — Safety of the artifact.** The DashboardSpec intermediate artifact and permissions-through-every-layer are non-negotiable invariants. Nothing ships that lets an LLM emit arbitrary executable UI or expose rows the requester can't see. A GES that is less capable but safe beats a capable one that isn't.
2. **P0 — The capability must live in Gaia, not the client.** Proof obligation (brief §5): two *different* external agents, neither knowing OpenUI exists, generate useful experiences from the same Gaia MCP. This is the defining product test.
3. **P1 — Experience Contract first.** Schemas before engines. `ExperienceSpec`/`DashboardSpec`, `ComponentDef`, `DataBinding`, `InteractionDef`, `LifecycleDef`, `ExperienceProfile`, `CompositionResult`. The contract is what makes composition learnable, rendering controlled, and QA testable.
4. **P1 — E2E demo path.** "Show me where delivery friction is getting worse" → intelligence + rendered experience, ephemeral → savable → adaptive. The demo is the acceptance spine; build phases toward it.
5. **P2 — Personalization depth.** Profile store + learning stub (privacy-preserving, explainable, reversible) in early phases; full behavioral/contextual learning later. Adapt conservatively — over-adaptation frustrates users.
6. **P2 — Headless Work Management as killer consumer.** Application Engine → Data/Event Infra → Generative Experience Runtime; Level 1 dashboards → Level 2 workspaces → Level 3 applications. This is the flagship *consumer* of GES, sequenced after the core service works.

**Explicit non-goals for this plan's phases:** arbitrary HTML/JS generation; a proprietary wire protocol (MCP Apps is the delivery target, with fallbacks); client-side composition intelligence; shipping personalization ML before the explain/reverse controls exist.

---

## 2) Requirements

### R1 — MCP surface
- `gaia.query` (signals, patterns, paths, evidence), `gaia.execute` (agentic runtime / 8-step workflow), `gaia.create_experience` with `update` / `save` / `explore` variants.
- Every tool: identity-scoped, ledger-logged, cost/latency recorded by Router Agent's model+LoE+skill selection.

### R2 — Experience Contract (schemas, define-first)
- JSON Schemas for all seven contract types (§1 P3 above), plus the canonical example DashboardSpec from the brief thread: `{title, purpose, components: [trend_chart/heatmap/network_graph], interactions: [...], lifecycle, data_references}`.
- `render_spec` = what clients render; `DashboardSpec` = what agents author and Gaia validates. Validation is mandatory before render_spec emission.

### R3 — Component library (Lego bricks)
- Minimum 8 brick types covering the brief's four families: functional (form, table, filter), visual (card, layout), intelligence (graph, heatmap, timeline) + at least the 3 experience patterns (Kanban, sprint, scenario explorer).
- Registry with per-brick validation rules; validated compositions are captured, learned, and reused (composition memory).

### R4 — Engines
- **Experience Intelligence Engine:** UX Profile across visual/information/interaction/contextual dimensions; learning stub accepts explicit feedback + behavioral observation + contextual adaptation; private-by-default, reversible, explainable ("Why this chart? What have you learned about me?").
- **Composition Intelligence Engine (Lego Master Builder):** intent + UX profile + component library → experience. Delegates to validated composition memory before generating fresh.

### R5 — Rendering runtime
- MCP Apps (`ui://` resource, sandboxed) as primary; `render_spec` for client-side controlled renderers; `render_url` as universal fallback. Gaia retains its own fallback renderer (OpenUI-inspired, not dependent).
- Capability-aware delivery: respond with the best path the requesting host supports.

### R6 — Permissions, provenance, lifecycle
- Permissions enforced at query, composition, and render layers — a generated experience can never widen data visibility beyond the requester's scope.
- Reproducibility: render_spec → data provenance → revisit.
- Lifecycle states: ephemeral | persistent | adaptive (new Gaia signals) | monitored | shared (explicit publish + ACLs).

### R7 — Workforce integration
- Full delegation protocol per brief §5 (Associate → Scotty → C-Suite+Router Agent → Orchestrator → Working Agents/Ephemerals → QA #1 → QA #2 → approval → Scotty verifies → Associate notified).
- The Router Agent logs `skills_checked/skills_used/cost/latency/quality` per subtask to `ledger.jsonl`; Tribble manages persistent-vs-ephemeral org; dual QA with `/loop until PASS`.

---

## 3) Phased plan (scope for Orchestrator handoff)

### Phase 0 — Contract & registry (Worf-gated)
**Deliverables:** R2 JSON Schemas + example DashboardSpec; component registry skeleton with the 8 bricks + 3 patterns and validation rules.
**Exit:** Schemas reviewed by Scotty-CTO; example spec validates; registry accepts and validates all 11 entries.
**LoE guidance:** M; mostly schema authoring + validation tooling.

### Phase 1 — MCP tools + rendering path (Worf-gated)
**Deliverables:** `gaia.query`, `gaia.execute`, `gaia.create_experience` (create/update/save/explore) live and callable; rendering runtime with MCP Apps primary + render_spec/render_url fallbacks; permissions enforcement at all layers.
**Exit:** Acceptance items 1 and 5 of brief §6; a permissions negative test (requester cannot see out-of-scope rows through any GES path).
**LoE guidance:** L; the largest phase — MCP server, renderer, permission plumbing.

### Phase 2 — Intelligence & composition (Worf-gated)
**Deliverables:** Experience Intelligence profile store + learning stub; Composition Intelligence Engine with composition memory; adaptive lifecycle (experience updates when Gaia detects new signals).
**Exit:** Acceptance items 3 and 4; "Why this chart?" explainability query returns an auditable answer; profile changes reversible.
**LoE guidance:** L; deferred-detail boundary — Scotty-CTO owns engine internals.

### Phase 3 — Demo & proof (Worf-gated)
**Deliverables:** The end-to-end demo (brief §6 item 6): friction query → intelligence + rendered experience → ephemeral → save → adaptive update. The two-external-agents proof obligation (§5).
**Exit:** Full brief §6 checklist green; dual QA PASS; Scotty verification.

### Phase 4 — Killer consumer: Headless Work Management (scoped separately)
Application Engine → Data/Event Infra → Generative Experience Runtime; Levels 1→3; Experience-Profile-driven personalization. **Do not start until Phase 3 exit.** A separate plan/brief should be commissioned for this; this document only fixes the sequencing constraint.

**Cross-phase requirements (every phase):** Worf gating on each phase exit; Scotty-pinned; no secrets in logs; $ caps honored; ledger entries for every subtask; Router Agent's model+LoE+skill selection logged per subtask.

---

## 4) Acceptance criteria (from brief §6, restated as testable)

1. `gaia.query`, `gaia.execute`, `gaia.create_experience` (+ update/save/explore) callable via MCP.
2. Experience Contract JSON Schemas + validating example DashboardSpec exist in-repo.
3. Component registry with ≥8 brick types + 3 experience patterns, each with validation rules.
4. Experience Intelligence profile store + privacy-preserving learning stub (explicit + behavioral + contextual inputs).
5. GES rendering path produces an interactive artifact in the requesting client's context (MCP Apps, else render_spec/URL fallback).
6. Demo: delivery-friction query returns intelligence + rendered experience with ephemeral→savable→adaptive lifecycle.
7. All phases Worf-gated, Scotty-pinned, no secrets in logs, $ caps honored, ledger entries for every subtask.
8. **(Proof obligation)** Two different external agents, blind to OpenUI, independently generate useful experiences from the same Gaia MCP.

Each item needs a named test artifact owned by QA #1 and re-verified by QA #2 before phase exit.

---

## 5) Risks & open questions (for Scotty-CTO / C-Suite)

- **MCP Apps host coverage varies** — capability detection and fallback ordering need an engineering decision (R5).
- **Composition memory poisoning / degenerate reuse** — validated-composition learning needs a quality gate before reuse; owner: Phase 2 QA.
- **Personalization trust** — over-adaptation frustrates users (per brief §3); default to conservative adaptation until the learning stub has evidence.
- **Schema churn** — the Experience Contract will want to evolve after Phase 1; version the contract from day one so clients don't break.
- **Open questions deferred to Scotty-CTO:** storage for profile store, renderer implementation stack, MCP capability detection mechanism, composition-memory representation, ephemeral-agent sizing for Phase 1 subtasks.

---

## 6) Handoff package for Project Orchestrator

- Phases 0–3 above, each with deliverables/exit criteria/LoE.
- Reference harness: `docs/tribble-fleet-plan.md`, `docs/PLAN-finish-line.md`, `workforce-budget/live-catalog.json`, `live-skills.json`, `ledger.jsonl`.
- Orchestrator distributes to Tribble-created Working Agents + Ephemerals with bot instructions per brief §5; dual QA loops mandatory; no work bubbles up unverified.
- Engineering decisions not in this plan belong to Scotty-CTO. This plan intentionally stops at *what* and *why*, and *when it's done*.

---

## Delegation log

- **Model:** rits/zai-org/glm-5-3 (via enmas-chat, Kirk/picard PM subagent)
- **LoE:** High (brief-directed high-thinking planning; product priorities, phased scope, acceptance, risk)
- **Skill used:** none (no matching Hermes skill for product planning; grounding research done via web search per brief §8)
- **Sources:** `docs/gaia-ges-brief.md` (sole intent source) + public verification of OpenUI README, MCP Apps spec (SEP-1865, ext-apps repo) — see §0
