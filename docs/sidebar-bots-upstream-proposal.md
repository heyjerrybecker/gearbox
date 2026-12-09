# Upstream Contribution: `sidebar.bots` Grouping Area for Hermes Desktop

**Upstream:** `NousResearch/hermes-agent` — `apps/desktop/src/app/chat/sidebar/index.tsx`
**Related:** team-groups plugin spec `docs/team-groups-toggle-spec.md`, Grok Bot reference screenshot
**Author:** Jerry Becker + Scotty (Gearbox) · **Scope:** feature request + reference design
**Status:** Draft for Worf review → PR to upstream after Jerry approval

---

## 1. Problem

The BOTS left-nav is a flat scroll of 1:1 DMs (Scotty Orchestrator, Router Agent, Iris, Kirk, Worf, O'Brien, Tribble, Uhura, Gaia/Gearbox orchestrators + devs). Users with project teams (Gaia, Gearbox, Jira Alternatives, PLM AI Enablement) want the **inside-the-BOTS** grouping shown in the Grok Bot reference — collapsible project headers with avatar-left-of-name rows — not a separate `Teams` page in the outer icon rail.

Current plugin SDK only offers:
- `routes` (`ROUTES_AREA = 'routes'`) + `sidebar.nav` (`SIDEBAR_NAV_AREA = 'sidebar.nav'`) — outer-rail pages
- `sidebar.profileGroup.header` (`SIDEBAR_PROFILE_GROUP_HEADER_AREA`) — per-gateway header, not per-project-team grouping

There is **no contribution area that can replace/group the BOTS list itself** (`$sessions` / `$agents` render in `ChatSidebar`).

## 2. Proposed area

```ts
// apps/desktop/src/app/routes.ts (new export alongside SIDEBAR_NAV_AREA)
export const SIDEBAR_BOTS_AREA = 'sidebar.bots'

/**
 * Payload of a `sidebar.bots` render contribution.
 * If a plugin provides one, ChatSidebar renders it INSTEAD of the flat DM list.
 * If none, ChatSidebar renders the current flat list (back-compat — no behavior change).
 *
 * The render receives the live sessions snapshot so plugins can derive
 * unread counts, presence, and search filtering without re-fetching.
 */
export interface SidebarBotsContribution {
  /** Optional: let core handle search filtering; plugin gets pre-filtered sessions. */
  searchQuery?: string
  render: (ctx: {
    sessions: SessionInfo[]
    agents: AgentInfo[]
    query: string
    onSelectSession: (id: string) => void
    onSearchChange: (q: string) => void
  }) => ReactNode
}
```

**Rendering contract (in `ChatSidebar`):**

```tsx
const botsContributions = useContributions(SIDEBAR_BOTS_AREA)
const BotsView = botsContributions[0]?.render
  ? () => botsContributions[0].render({ sessions, agents, query, onSelectSession, onSearchChange })
  : () => <FlatBotsList ... />   // current flat render, unchanged
```

- Single-winner (first contribution wins): prevents stacking conflicts when both team-groups + pixel-worlds try to own BOTS.
- Core search bar stays owned by `ChatSidebar` — contribution receives `query` + `onSearchChange` so filtering stays consistent.
- Fallback is the existing flat list — **zero breaking change** when no plugin is installed.

## 3. Team-groups plugin as first consumer

```js
// ~/.hermes/desktop-plugins/team-groups/plugin.js (after upstream lands)
export default {
  id: 'team-groups',
  name: 'Team Groups',
  register(ctx) {
    ctx.register({
      id: 'team-groups-bots',
      area: 'sidebar.bots',
      render: ({ sessions, query, onSelectSession }) => jsx(GroupedBotsList, { sessions, query, onSelectSession })
    })
  }
}
```

`GroupedBotsList` reads `~/gearbox/workforce-budget/org-chart.json` via `host.request('fs.read')`, falls back to `host.request('projects.list')` per existing spec, groups by `project_teams` (+ `fleet.c_suite` first, per `team-groups-toggle-spec.md §3`), renders collapsible headers `Project · Count ▸/▾` with avatar rows, persists collapsed state + `By Project ↔ By Team` toggle in `localStorage` (keyed by `org-chart.json#updated_at`).

Worf gate: read-only grouping, no new permissions, no cross-profile writes, no secrets.

## 4. Alternatives considered

| Alternative | Why not |
|-------------|---------|
| Overlay chip in BOTS header that hides flat list and mounts grouped view in-place (current workaround) | Fragile positioning, requires DOM scraping of `ChatSidebar` internals; breaks on core layout changes. |
| Repurposing `sidebar.profileGroup.header` per project | That area is per gateway/profile group, not per project-team; would mis-render and confuse tribble lifecycle. |
| New outer-rail page at `/team-groups` (current workaround) | Does not meet user ask: grouping *inside* the BOTS nav under the BOTS tab. |

## 5. Testing

- Extend `apps/desktop/src/app/chat/sidebar/chat-sidebar.integration.test.tsx`:
  ```ts
  registry.register({ area: SIDEBAR_BOTS_AREA, id: 'team-groups-bots', render: () => <GroupedFake /> })
  expect(screen.getByText('C-Suite 7 ▾')).toBeInTheDocument()
  ```
- No-contribution case: assert flat list still renders (existing tests pass unmodified).
- Manual QA: toggle, collapse/expand per header (click + Enter/Space, ≥44px hit area), unread dot rollup, empty-team header `Team · 0`, `By Project ↔ By Team` persistence across reload, `prefers-reduced-motion` (150ms ease), 960px + mobile full-width.

## 6. Rollout

1. Draft this doc → Worf review (no new permissions, read-only contribution).
2. PR to `NousResearch/hermes-agent` with the 15-line `SIDEBAR_BOTS_AREA` addition + test — tagged `desktop-plugins`.
3. Once merged, publish `team-groups` v2.1 consuming the new area; deprecate the overlay workaround and the standalone `/team-groups` route.
4. Link from `gearbox/docs/tribbe-fleet-plan.md` once live on `main`.

## 7. Reference screenshots

- Grok Bot: collapsible project groups (`Ops 4`, `Growth & Comms`, `Finance & Legal`) with avatar-left-of-name rows, collapsed chevrons, system/product collapsed at bottom — the target UX inside Hermes BOTS.
- Current Hermes BOTS: flat list `Scotty Orchestrator 2m … Router Agent 1h … Iris 4h …` — the grouping replaces this when team-groups is enabled.
- Current outer-rail `Teams` page at `/team-groups`: standalone fallback; retained until `sidebar.bots` ships.

---
*Pairs with `docs/team-groups-toggle-spec.md` §2–5 for UX details, `docs/agent-naming-convention.md` (Project/Role), `docs/tribble-context-first-rule.md` (context-first).*
