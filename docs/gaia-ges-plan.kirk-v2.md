# Gaia Generative Experience Service (GES) — Build Plan (Kirk v2)

**Author:** Kirk (PM) · **Input:** `docs/gaia-ges-brief.md`
**Status:** DRAFT — not committed, not handed off.
**Relationship to `docs/gaia-ges-plan.md`:** that file already existed (untracked, authored by a `glm-5-3` PM subagent) when I went to write. I did not overwrite it. This v2 adds what the brief asked for and v1 lacks: per-phase $ caps, negative-test acceptance, the two-client ownership proof design, L1→L3 entry criteria, Tribble wiring, and a mapping onto the existing Gaia backlog. Someone should merge the two (**D0**).
**LoE/model package:** Router Agent's routing package was not received. Caps and sizes below are my proposals for the Router Agent to replace.

## Evidence labels
**[V]** verified by me this session · **[R]** read in a source, not independently tested · **[A]** assumption/recommendation · **[?]** unknown

---

## §0 Research grounding

**OpenUI (`wandb/openui`) [V, README read].** Apache-2.0, ~22.8k stars, 0 releases/tags. Prompt → LLM-generated HTML → live render → convertible to React/Svelte/Web Components; Python backend + React frontend; LiteLLM routing. W&B calls it a tool to "test and prototype." *Survives:* the prompt→render→refine loop as UX. *Does not:* the artifact — OpenUI's output is LLM-authored markup; our invariant forbids that. I read the README only, not the source, so I make no claims about its internals.

**CHI '25 — *Generative and Malleable User Interfaces with Generative and Evolving Task-Driven Data Model* (Cao, Jiang, Xia) [V, arXiv 2503.04084 abstract/intro/pipeline; DOI 10.1145/3706598.3713285].** Code-generation makes iterative edits discontinuous and opaque; instead generate a task-driven data model (object-relational schema + dependency graph + structured data) → UI specification → rule-based render; user edits mutate the model, not code; includes an "Inspect" tool. Prototype "Jelly," technical eval + user study. *Survives:* spec-first design, edits-mutate-the-spec, inspectability → our `explain` block. *Caveat:* a prototype on open-ended consumer-style tasks; it does not validate enterprise analytics under permission constraints. I did not read the study numbers.

**Efficient Personalization of Generative User Interfaces (Peng, Das, Bigham, Wu) [V, arXiv 2604.09876 abstract].** 20 participants judged the same 600 UI pairs; agreement was low (Krippendorff's α = 0.25). A few pairwise judgments weight prior users' preferences instead of a fixed attribute rubric; 12-user online study preferred it over baselines. *Survives:* no global "good UI" rubric; learn per-user from pairwise feedback; cold-start from similar-user priors; per-user signal must override priors because α is low. *Caveat:* small samples, general UI aesthetics — applying it to dense analytical views is an extrapolation [A].

**Claim I could not source:** the brief says "adapting too aggressively frustrates users." I did not find it in the sources I read. I keep a conservative adaptation budget (§P4) as a design choice [A], not as cited research.

**MCP Apps [V, ext-apps README + modelcontextprotocol.io overview].** Extension to core MCP (spec `specification/2026-01-26/apps.mdx`, not read in full). A tool declares `_meta.ui.resourceUri` → `ui://` HTML resource → host renders it in a sandboxed iframe → JSON-RPC over `postMessage`; the app can call server tools through the host; `_meta.ui.csp`/`permissions` limit origins and capabilities. README states host support varies. SDKs shown are TypeScript/Node (Node 20+); **I did not verify a Python server SDK [?]** — Gaia's MCP server is Python, so P0 includes a spike. (v1 cites "SEP-1865"; I did not independently confirm that identifier.)

**Key design move.** MCP Apps wants HTML; we forbid LLM-authored HTML. Resolution: Gaia ships **one fixed, audited renderer bundle as the `ui://` resource**, and the validated `render_spec` is *data* passed to it. The LLM only produces the spec. The iframe sandbox protects the host from us; our validator protects the user from the LLM.

**Delivery order [A]:** (1) MCP Apps `ui://` where the host supports it; (2) `render_spec` JSON for a client renderer; (3) `render_url` — gated, because hosting (#124/#126) is parked; a local viewer served by the MCP server is the interim.

---

## §1 Product statement
Gaia exposes Intelligence (`gaia.query`) and Experiences (`gaia.create_experience`) over MCP. Agent owns intent; Gaia owns intelligence + experience generation; client owns rendering.

## §2 Mapping onto the existing Gaia backlog (reuse, don't duplicate)
Board state is from the last data I had (Nov 16) and may be stale [A]. Confirmed today only that both branches exist locally [V].

| Item | Known state | GES relationship |
|---|---|---|
| `feat/narrative-card-schema` (InsightCard) | exists, **unmerged** [V] | Becomes the `insight_card` brick contract; merge/review is a P1 dependency |
| `codex/gaia-mcp-pilot` (#228, 63b0183) | exists [V]; read-only, account allowlist + bearer token, no user-entitlement propagation [R] | Base for `gaia.query`; entitlement propagation is a **hard gate** for I2 |
| #231 observation scope/privacy | description empty as of Oct 26 [R] | Prerequisite for any audience beyond Jerry |
| #197 data-quality display | spec pending | Coverage annotation is non-personalizable (I5) |
| #227 evidence inflation | fix on main; historical audit open [R] | No external display of promoted-pattern claims until audit scope closes |
| #149, #195, #233, #230 | open / unwired | Recommend they become GES patterns instead of separate renderers [A] |
| #132, #198 containment | fix only on a local branch as of Nov 16 [R] | **GES must not displace these** (R1) |

## §3 Invariants (Worf gates enforce)
- **I1** No LLM-authored markup/code; only a schema-valid `ExperienceSpec` is accepted.
- **I2** Permissions at every layer; data resolved server-side for the *requesting principal*; cross-scope references rejected at validation.
- **I3** Read-only first; the v0.1 schema has no write action.
- **I4** Reproducible: `query_hash`, `as_of`, scope, composition id recorded.
- **I5** Never-personalizable: confidence/KnowledgeState, data-quality/coverage annotation, provenance, scope.
- **I6** Profile is per-principal, private, inspectable, resettable, exportable, deletable.
- **I7** No secrets in logs; ledger entry per subtask; $ caps honored; no paid subscriptions.

## §4 Experience Contract v0.1 (DESIGN PROPOSAL — not machine-validated)
I tried to validate this schema against JSON Schema 2020-12 this session; the run was blocked awaiting approval and **never executed**. Treat this section as untested. **P0 task 1 is to validate it.**

Types: `ExperienceSpec`, `ComponentDef`, `DataRef`, `InteractionDef`, `LifecycleDef`, `ExperienceProfile`, `CompositionResult`. `render_spec` = validated `ExperienceSpec` + render hints.

```jsonc
{
  "spec_version": "ges/0.1", "experience_id": "exp_<id>",
  "title": "…", "purpose": "…",
  "intent": { "text": "…", "class": "trend_investigation" },
  "requester": { "principal_ref": "…", "scope_ref": "…" },
  "data_references": [ { "ref_id": "d1", "source": "gaia.query", "query_hash": "…",
                         "as_of": "<ISO8601>", "row_scope_ref": "…" } ],
  "components": [ { "id": "c1", "type": "<closed enum>",
                    "binding": { "ref_id": "d1", "fields": ["…"] },
                    "props": { /* scalars only */ } } ],
  "interactions": [ { "id": "i1", "trigger": { "component_id": "c2", "event": "select" },
                      "action": "filter|drill_down|expand_evidence|navigate",
                      "target_component_id": "c3" } ],
  "lifecycle": { "mode": "ephemeral|persistent|adaptive|monitored|shared",
                 "ttl_seconds": 3600, "acl_ref": "required iff shared" },
  "explain": { "why_this_view": "…", "profile_signals_used": [] }
}
```
Rules: `additionalProperties:false` everywhere; closed enums for bricks and actions; `props` scalars only; every binding resolves to a declared `DataRef`; `shared` requires an ACL.

## §5 Component library
**P1 bricks (read-only, 8):** `table`, `filter`, `insight_card`, `layout`, `trend_chart`, `heatmap`, `network_graph`, `timeline`. **Deferred:** `form` (implies writes → ships with the L2 gate).
*Brief discrepancy:* the brief's brick families (3 functional + 2 visual + 3 intelligence) include `form` and omit `trend_chart`, yet its own example uses `trend_chart`. I included `trend_chart` and deferred `form` [A] — **D2**.
**3 read-only patterns:** Trend Investigation (insight card + trend chart + evidence table — the demo); Portfolio Heatmap Drill-down; Evidence Map (aligns with #233). Kanban/sprint/scenario-explorer need writes → L2, out of scope here.
Each brick declares allowed bindings, required fields, max data size, and an accessibility contract. Validation is deterministic — no LLM in the validator.

## §6 Phases (caps are proposed ceilings on LLM spend [A], not measured costs)
Per phase: one delegation level, max 2 concurrent agents, Worf PASS before commit, ledger per subtask, max 3 QA-loop iterations then escalate.

**P0 Ground & Contract — $0, size S.** Validate §4; build fixtures; spike Python-server `ui://` support vs Node shim; ADR on renderer. *Acceptance:* 1 positive golden spec validates; ≥12 negative fixtures rejected (unknown brick e.g. `iframe`; raw `html`/`script` key; `<script>`/`javascript:` in string props; write action; `shared` without ACL; `DataRef` missing scope; binding to undeclared `ref_id`; cross-scope ref; oversize spec; duplicate ids; wrong `spec_version`; extra properties). *Gate:* Worf spec-injection threat model.

**P1 Library + renderer — $0–5, size M.** 8 bricks + one static renderer (text-node rendering, no `innerHTML`, strict CSP, no external origins), shipped as `ui://` resource and local viewer; review/merge InsightCard branch. *Acceptance:* golden-render per brick × pattern; hostile strings render inert in every field; renderer makes no network calls except host-mediated `tools/call`; a11y checks pass. *Gate:* Worf (XSS/CSP), Iris (a11y/visual).

**P2 MCP surface — $5, size M.** `gaia.query` (read-only, principal-scoped, built on #228), `gaia.create_experience`, `explore`. `update`/`save` arrive in P5. `gaia.execute` is a stub returning "not implemented" until P6. **Hard gate:** server-side principal→scope resolution proven with two principals of different scope; P2 does not PASS without it (depends on #231). *Acceptance:* unauthenticated → 401/403; principal B never receives rows only A may see; provenance on every response.

**P3 Composition Intelligence v1 — $25, size L.** Deterministic-first, LLM-fallback; LLM fills only `title/purpose/explain` under schema constraint; validator-repair ≤2. Learned compositions = a composition ledger of validated specs + outcome signals, retrieved by outcome quality; v1 is retrieval + ranking, not model training [A]. *Acceptance:* ≥90% of a fixed 30-intent set yields a valid spec within ≤2 repairs [A threshold]; 0 invariant violations; cost/latency per intent class recorded. *Gate:* Worf (prompt injection via signal text), Scotty-CTO.

**P4 Experience Intelligence v1 — $25, size M.** Per-principal profile: explicit (pairwise A/B, thumbs, reset), behavioral, contextual; role-prior cold start; per-user signal overrides priors. Personalization chooses among validated compositions only; the I5 set is enforced by the validator. Adaptation budget [A]: ≤1 layout change/principal/week unless requested. *Acceptance:* reset deletes all profile data (verified); export works; removing a signal changes next composition predictably; attempt to personalize away confidence/coverage is rejected. No claim of personalization benefit without a ≥8-user pairwise study [A]. *Gate:* Worf (privacy), Iris (explain copy).

**P5 Lifecycle + demo — $15, size M.** persistent / adaptive / monitored / shared (explicit ACL). Notification channel undecided (**D5**, ties to #149); default pull, no push. *Demo:* "Show me where delivery friction is getting worse" → intelligence + experience, ephemeral → saved → adapts after a new signal, on real Gaia data under a real principal scope. *Precondition for any non-Jerry audience:* #231 closed and #227 audit scope closed.

**P6 Ownership proof + L1→L3 gate — $20, size M.**
*Proof (designed, **not yet run**):* two different MCP clients, each given only the tool list and the same prompt; neither config/prompt contains brick names, "OpenUI," or schema details (grep-verified). Pass: both receive validating specs; both render via the path their host supports; a narrower-scope principal on client B sees strictly fewer rows. Any failure means capability is leaking into the client — fix Gaia, not the client.

| Level | Meaning | Here |
|---|---|---|
| L1 | Humans get assembled read-only experiences; agents write to existing systems of record; Gaia is not a system of record | **In scope (P0–P5)** |
| L2 | Gaia hosts a typed work-object model with permissioned actions + human confirm; adds `form`, real `gaia.execute` | **Design spike only** |
| L3 | Generative applications | **Out of scope** |
L2 entry: P2 entitlement gate PASS; P6 proof PASS; Worf-approved action allowlist + audit trail (Merkle log reuse); explicit Jerry go/no-go (**D7**). A Jira replacement is a separate research effort, not absorbed here.

## §7 Tribble wiring (PROPOSAL — I created nothing)
Whether `gaia-orchestrator` exists is [?]. Proposed: `gaia-orchestrator` (persistent; criteria + QA #1), `ges-contract` (persistent; schemas/validator), `ges-renderer` (persistent; bricks/a11y/XSS), `ges-composer` (persistent; composition + profile), `ges-proof` (ephemeral; two-client harness). Persistent only where context pays off across ≥3 tasks, per the fleet plan. No retire/delete actions.

## §8 Ledger + dual QA
Ledger per the fleet plan plus `spec_valid`, `repair_count`, `render_ok`, `scope_violations` (**must be 0**), `composition_id`, `profile_used`. QA #1 gaia-orchestrator; QA #2 Worf / Scotty-CTO / Iris by domain; fixes → `/loop`, max 3 iterations, then escalate to Jerry.

## §9 Risks (ranked)
R1 displacing containment (#132/#198/#227 audit) — P5 external exposure is gated on them · R2 permission leak (blocked until entitlement propagation exists) · R3 injection via attacker-influenced signal text rendered in UI · R4 MCP Apps host variance + unverified Python server support · R5 personalization on weak evidence (α=0.25, small studies) · R6 hosting dependency for `render_url` · R7 scope creep into a Jira replacement.

## §10 Decisions needed (not mine)
**D0** merge or choose between v1 and this v2 · **D1** confirm GES is authorized (the brief says Jerry approved; I haven't seen it) · **D2** brick list · **D3** first MCP Apps host and second proof client · **D4** `render_url`: wait for hosting vs local viewer · **D5** #149/#195/#233/#230 as GES patterns? notification channel · **D6** ratify/replace $ caps with Router Agent's matrix · **D7** L2 go/no-go (later).

## §11 Handoff status
Not committed or pushed (the gearbox tree has unrelated modified files). **Not handed to the Gaia Orchestrator:** the brief's preconditions were Router Agent's routing package (not received) and the orchestrator existing ([?]). I asked Tribble for nothing.
