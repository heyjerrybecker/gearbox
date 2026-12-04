# Team Grouping Toggle — Left-Nav Spec

**Author:** Scotty (with Jerry) · **Inputs:** `workforce-budget/org-chart.json`, `hermes project list`, Grok-style grouping screenshot
**Audience:** Desktop plugin implementer + Worf (no new permissions, no group-chat semantics)
**Status:** Draft — approved for mockup

---

## 1) Goal

Group the DM left-nav by **project/team**, not group chats. Each section is a collapsible header; clicking the name expands/collapses agents within. Cross-project agents stay in one canonical group (no chat duplication).

**Source of truth:** `org-chart.json` → `project_teams.*` + `fleet.c_suite` → maps directly to nav sections.

```
Gaia 6 ▾
  Gaia Orchestrator
  Gaia Dev
  Gaia PM
  ...
Gearbox 4 ▸ (collapsed)
  Gearbox Dev
  ...
PLM AI Enablement 3 ▾
  PLM Orchestrator
  ...
C-Suite 7 ▾
  Scotty · Orchestrator (Pike)
  Worf · CISO
  ...
```

## 2) UX

- **Toggle:** `By Project ↔ By Team` chip at top of left nav (persists per profile, default: `By Project` for backwards compat — red Hatters keep existing view; switch once to `By Team`).
- **Headers:** `Project · Count  ▸/▾` (chevron right = collapsed, down = expanded). Click target = entire header row (≥44px hit area). Keyboard: Enter/Space toggles; focus ring visible.
- **Collapsed state:** header + count + unread dot if any child has unread. Expanded: indented agent rows (8-12px indent, same DM row styling).
- **Drag:** optional v2 — drag agent between teams reassigns its `project_teams` entry (requires confirmation; out of v1).
- **No group chats:** grouping is view-only. DMs remain 1:1; @mentions work as today.
- **Empty teams:** show dimmed header `Team · 0` — still collapsible, useful when Tribble hasn't spawned yet.
- **Persistence:** collapsed/expanded per section in `localStorage` keyed by `org-chart.json#updated_at` — survives reload, resets only on org-chart bump.

## 3) Data contract

- Read `org-chart.json` (fallback: `hermes project list` → one section per Project slug).
- Each section: `{ key, label, count, unread, agents: [{ id, display, role, lifecycle }] }`
- Unread: sum of child's unread from existing DM badge state (no new store).
- No writes in v1 (read-only grouping) — Worf PASS trivial.

## 4) Implementation (desktop plugin)

- New plugin `team-groups` — `plugin.js` subscribes to `org-chart.json` + `projects.db` via the existing desktop gateway (poll 30s, or event on profile change if available).
- Renders above the existing nav via a prepend; original nav stays as fallback when `By Project` selected.
- Pure CSS + DOM — no canvas, no deps. Respects `prefers-reduced-motion` for expand/collapse (150ms ease).
- 960px + mobile: headers full-width, agents stack; no horizontal overflow.

## 5) QA

- No console errors on toggle, collapsible headers toggle on click + keyboard, unread dots roll up correctly, fallback to `By Project` when org-chart missing.
- Worf: no new permissions, no cross-profile writes, no secrets surfaced, no background jobs scheduled.
- Troi (optional): pass on grouping affordance copy if we ship copy changes.

## 6) Rollout

- Mockup in `docs/pages/mockups/team-groups-toggle.html` for Jerry approval.
- Ship as plugin behind feature flag `teamGroupsToggle` — default off until Jerry flips.
- After approval: one commit to `gearbox` + docs mention in `tribbe-fleet-plan.md`.

---

*Pairs with `docs/agent-naming-convention.md` (Project/Role) + `docs/tribble-context-first-rule.md` (context-first).*
