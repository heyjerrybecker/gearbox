# Gaia Generative Experience Service (GES) — Forward-Thinking Build Brief

**This doc is the single source of context for the delegation chain below. Every downstream agent reads it — no tribal knowledge.**

---

## 1) What Jerry just approved to build (intent)

Build Gaia's **Generative Experience Service (GES)** — Gaia owns the ability to turn
**organizational intelligence** into a **visual/interactive experience** and return it
to the requesting agent/client for rendering.

- **Agent owns intent.** User → Associate Agent (e.g., Scotty) → understands question + orchestrates.
- **Gaia owns intelligence + experience generation.** Signals → Scanners → Patterns → Paths → Pattern Library + Experience Intelligence + Composition Engine → `create_visual_experience()` → `{render_spec, data_references, interactions, lifecycle}`.
- **Client owns rendering.** Web app / enterprise portal / mobile / agent chat renders via a controlled component library (Lego bricks), not arbitrary HTML/JS.

**Why this matters:** This is the post-dashboard architecture:
`Associate prompts Scotty once → C-Suite plans + Router Agent packages (model+LoE+Compass skill) → Project Orchestrator distributes → Working Agents execute → QA #1 (project) → QA #2 (C-Suite) → Scotty → Associate`, and for GES
specifically: **the interface is no longer a fixed surface — it's assembled on demand around intent.**

**Also in scope (per your thread):** Headless Work Management (Jira alternative) as the killer consumer:
`Application Engine (capabilities, rules, permissions) → Data/Event Infra → Generative Experience Runtime (OpenUI-inspired, controlled components)`.
Level 1 generative dashboards → Level 2 generative workspaces → Level 3 generative applications. Personalized via Experience Profile (visual/information/interaction/contextual, learned explicitly + behaviorally + contextually).

---

## 2) The north star sentence (build to this)

> **Gaia exposes two things via MCP: Intelligence (what happened, why, what might happen) and Experiences (how a human best understands/acts on it) — consumed independently or together, inside a self-adapting workforce org that routes, builds, QA's, and learns from every task.**

---

## 3) Non-negotiable invariants (Worf-gated)

- **Dashboard Spec intermediate artifact** — LLM never emits arbitrary JS with unrestricted data. GES generates a `DashboardSpec` (title/purpose/components with `source` bindings to validated Gaia data + `interactions` + `lifecycle` + `data_references`), and only a controlled renderer executes it.
- **Permissions flow every layer** — identity/authorization/data scope enforced; a generated experience never exposes rows the requester can't otherwise see. Reproducibility: render_spec → data provenance → ability to revisit.
- **Reproducibility + lifecycle:** ephemeral | persistent | adaptive (as Gaia detects new signals) | monitored | shared (explicit publish, explicit ACLs).
- **Explainable personalization + privacy:** "Why this chart? What have you learned about me?" — profile is private-by-default, reversible, not silently destructive. Cite: adapting too aggressively frustrates users.
- **Controlled component library (Lego):** functional bricks (form/table/filter) + visual bricks (card/layout) + intelligence bricks (graph/heatmap/timeline) + experience patterns (Kanban/sprint/scenario explorer). Validated compositions are learned and reused.
- **MCP Apps-aware delivery (no proprietary protocol lock-in):** `render_url` | `render_spec` (client renderer) | `embedded interactive UI` (MCP Apps). Gaia retains fallback.

---

## 4) Architecture to implement (what you're building)

```
Associate Agent — intent + orchestration
    │
    ├─ MCP: gaia.query                (signals, patterns, paths, evidence)
    ├─ MCP: gaia.execute              (internal agentic runtime: the fleet does the 8-step workflow)
    └─ MCP: gaia.create_experience    (the GES: create/update/save/explore experience)
              │
    Gaia Agentic Runtime (the fleet we just built)
    ├── Experience Intelligence Engine  (UX Profile: visual/information/interaction/contextual)
    ├── Composition Intelligence Engine (Lego Master Builder — intent + UX profile + component library → experience)
    ├── Component Library               (validated bricks + experience patterns)
    ├── Experience Contract             (experience schema, component schema, data schema, interaction schema, lifecycle schema)
    └── Rendering Runtime (+ MCP Apps / fallback renderer, OpenUI-inspired, not OpenUI-dependent)
```

**Experience Contract (define first, then implement):**
- `ExperienceSpec` / `DashboardSpec`, `ComponentDef`, `DataBinding`, `InteractionDef`, `LifecycleDef`, `ExperienceProfile`, `CompositionResult`
- `render_spec` is what clients render; `DashboardSpec` is what agents author and Gaia validates.

---

## 5) How this plugs into the workforce we just built

- **Delegation protocol (the forward-thinking part):**
  `Associate → Scotty (you, pinned Muse Spark) → C-Suite + Router Agent in parallel → Project Orchestrator (Gaia) → Tribble-created Working Agents + Ephemerals (with detailed bot instructions: what it is, what it does, key skills) → QA #1 (project) → QA #2 (C-Suite domain) → C-Suite approval → Scotty verifies → Associate notified.`
  - The Router Agent picks model+LoE+Compass skill for *every* subtask and logs `skills_checked/skills_used/cost/latency/quality` to `ledger.jsonl` → nightly re-rank of `model_loe_matrix` and skill relevance (recursive).
  - Tribble maintains a clean org chart: who is persistent vs ephemeral, when context outgrows one agent and must split for greater collective context.
  - Dual QA loops with `/loop until PASS` and specific fix feedback — no work bubbles up unverified.
- **Proof obligation:** Two *different* external agents consuming the same Gaia MCP must be able to generate a useful experience without knowing OpenUI exists — that proves `Gaia owns the capability, not the client`.

---

## 6) What "done" looks like (acceptance)

1. MCP tools live and callable: `gaia.query`, `gaia.execute`, `gaia.create_experience` (plus `update/save/explore` variants).
2. Experience Contract JSON Schemas + example DashboardSpec (the `{title, purpose, components:[trend_chart/heatmap/network_graph], interactions:[...]}` example in the thread).
3. Component library registry (at least the 8 brick types + 3 experience patterns) with validation rules.
4. Experience Intelligence profile store + learning stub (explicit feedback + behavioral observation + contextual adaptation, privacy-preserving).
5. GES rendering path that produces an interactive artifact viewable in the requesting client's context (MCP Apps where available, render_spec/URL fallback otherwise).
6. Demo: `Show me where delivery friction is getting worse` → Gaia returns intelligence + a rendered experience (ephemeral → savable → adaptive when Gaia detects new signals).
7. All phases Worf-gated, Scotty-pinned, no secrets in logs, $ caps honored, ledger entries for every subtask.

---

## 7) Source threads (why those recommendations exist)

- This brief's recommendations on Experience Profile, Composition Intelligence, experience lifecycle (ephemeral/persistent/adaptive/monitored/shared), and the AOS shared-service framing are grounded in the research you flagged — including the CHI '25 `Generative and Malleable User Interfaces` direction and the 2026 `Efficient Personalization of Generative User Interfaces` direction (learning from limited feedback), not invented here.
- Keep those citations discoverable in `docs/gaia-ges-plan.md` when Kirk writes the plan.

---

## 8) Research to ground before planning (Kirk: do this first in the plan)

Before authoring the build plan, anchor to public, high-quality context:

- **OpenUI repo** (`wandb/openui`): what it actually does vs doesn't (LLM-described UI → live render → export to React/Svelte/Web Components, LiteLLM routing, React frontend + Python backend, prototyping posture vs production enterprise runtime) — so GES is OpenUI-*inspired*, not OpenUI-*dependent*. See `docs/tribble-fleet-plan.md` + this doc's §3-4 on controlled component library + Experience Contract.
- **CHI '25 `Generative and Malleable User Interfaces`** (evolving, task-driven data models → reuse components/preferences across tasks) and **`Efficient Personalization of Generative User Interfaces`** (learning preferences from limited feedback) — these directly justify the Experience Profile + Composition Intelligence design.
- **MCP + MCP Apps** (tools as capability discovery, orchestration may live with host/runtime; Apps = interactive UI inside compatible clients): check current `https://github.com/modelcontextprotocol/specification` and/or `https://github.com/modelcontextprotocol/ext-apps` for the actual delivery mechanism, and document which rendering path is available vs fallback.

Document what you learned (with citations/links) in the plan's §0 — no invented claims about what OpenUI or MCP Apps definitely supports.

---

## 9) References for downstream agents

- Workforce spec: `docs/tribble-fleet-plan.md`, `docs/tribble-fleet-plan.md` fleet diagram (c924a35), Gearbox page `docs/pages/gearbox.html` + `docs/index.html` (living org chart FIG. 5A)
- Existing harness: `docs/PLAN-finish-line.md` (M0-M3), `workforce-budget/live-catalog.json` (40 models), `workforce-budget/live-skills.json` (748→12 Compass), `ledger.jsonl`
- This thread: pasted `pasted_content_*.txt` — the 6-turn Jerry+assistant thread covering (a) OpenUI+Gaia dynamic dashboards, (b) baking OpenUI into Gaia vs agent-level, (c) GES capability + Experience Contract, (d) AOS shared capability framing, (e) Generative Application Architecture + Lego model, (f) user-aware / Experience Intelligence + research, (g) Gaia MCP + agentic execution + MCP Apps delivery

> **Note to Kirk:** This doc is *not* the plan. It's the grounded input. Your job is to produce `docs/gaia-ges-plan.md` — the phased, scoped, costed, tested, Worf-gated plan that the Gaia Orchestrator can actually delegate.
