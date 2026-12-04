<!--- Copied into the GitHub issue body when opening the upstream request --->
<!-- URL: https://github.com/NousResearch/hermes-agent/issues/new -->

**Title:** `feat(desktop): sidebar.bots contribution area — grouped project-team view inside the BOTS nav`

---

### Summary

Allow a desktop plugin to replace the flat **BOTS** left-nav list with a grouped rendering — so project-team grouping lives **inside** the BOTS tab, not as a separate outer-rail page.

Current plugin SDK only offers `routes` + `sidebar.nav` (outer-rail pages). There is no area that can own the BOTS list itself (`ChatSidebar`'s `$sessions`/`$agents` flat list). Add `sidebar.bots` (`SIDEBAR_BOTS_AREA = 'sidebar.bots'`) with a single-winner render contract; when no plugin provides one, the flat list renders unchanged (zero breaking change).

### Motivation

Flat BOTS does not scale once project teams exist (Gaia, Gearbox, Jira Alternatives, PLM AI Enablement — each with an orchestrator + working agents). Users expect the Grok-style affordance — collapsible project headers with avatar-left-of-name rows, count badges, unread rollup — **inside** the BOTS tab.

We built the workaround as a standalone page at `/team-groups` (`sidebar.nav` + `routes`) to prove the data model and UX (see `gearbox/docs/team-groups-toggle-spec.md`), but the correct home is inside BOTS. Pixel Worlds has the complementary need for a live active/downtime view in the same space.

### Proposed change (minimal — ~15 lines + 1 test)

```ts
// apps/desktop/src/app/routes.ts
export const SIDEBAR_BOTS_AREA = 'sidebar.bots'

export interface SidebarBotsContribution {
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

```tsx
// apps/desktop/src/app/chat/sidebar/index.tsx
const botsContributions = useContributions(SIDEBAR_BOTS_AREA)
const BotsView = botsContributions[0]?.render
  ? () => botsContributions[0].render({ sessions, agents, query, onSelectSession, onSearchChange })
  : () => <FlatBotsList ... />
```

Single-winner (first registration wins) to avoid stacking conflicts; core owns the search bar and passes `query` + `onSearchChange` so filtering stays consistent.

### First consumer

```js
// team-groups plugin (after this lands)
ctx.register({
  id: 'team-groups-bots',
  area: 'sidebar.bots',
  render: ({ sessions, query, onSelectSession }) => jsx(GroupedBotsList, { sessions, query, onSelectSession })
})
```

GroupedBotsList reads `~/gearbox/workforce-budget/org-chart.json` via `host.request('fs.read')` → fallback `projects.list`, groups by `project_teams` + `fleet.c_suite` first, renders `Project · Count ▸/▾` headers (≥44px hit area, Enter/Space, focus ring), avatar-left-of-name rows, unread rollup, `By Project ↔ By Team` toggle persisted by `org-chart.json#updated_at`, `prefers-reduced-motion` respected.

### Alternatives considered

| Alternative | Verdict |
|-------------|---------|
| Chip in BOTS header that hides flat list + mounts grouped view via DOM scraping | Fragile, breaks on core layout changes |
| Reuse `sidebar.profileGroup.header` per project | Wrong scope (gateway/profile, not project-team) |
| Keep standalone `/team-groups` page | Does not meet the ask — grouping must be inside BOTS |

### Security / a11y / compat

No new permissions, no cross-profile writes, no secrets. Read-only grouping (Worf-gated). Keyboard + focus-ring + unread semantics preserved. When no plugin is present, existing UI and all existing `chat-sidebar.integration.test.tsx` cases pass unmodified.

### Testing

New case in `chat-sidebar.integration.test.tsx`:

```ts
registry.register({ area: SIDEBAR_BOTS_AREA, id: 'team-groups-bots', render: () => <GroupedFake /> })
expect(screen.getByText('C-Suite 7 ▾')).toBeInTheDocument()
```

Manual QA: toggle, expand/collapse per header, unread dots, empty `Team · 0`, persistence across reload, 960px + mobile, `prefers-reduced-motion` (150ms ease).

### Spec

Full write-up + reference screenshots: `gearbox/docs/sidebar-bots-upstream-proposal.md` (commit `9407359` on `heyjerrybecker/gearbox`).

---

**Labels:** `desktop`, `plugins`, `enhancement`
**Assignees:** (upstream maintainers)
**Projects:** (as appropriate)
