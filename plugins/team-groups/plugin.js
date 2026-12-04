/**
 * Team Groups — Left-Nav Grouping Toggle (v1)
 *
 * Replaces the flat DM list with collapsible project-team sections sourced
 * from gearbox/workforce-budget/org-chart.json, with fallback to hermes project list.
 * v1 is read-only, no group chats — DMs stay 1:1.
 *
 * Toggle: By Project ↔ By Team (persisted per profile). Click group header to expand/collapse.
 * Scotty centered at top, C-Suite first, every row: avatar left of name.
 * Theme: inherits Hermes vars (--foreground, --muted-foreground, --border, --card, --accent)
 *
 * QA: No new permissions, no secrets, no background jobs. Worf-gated scope.
 */

import { host } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useEffect, useState, useRef } from 'react'

const ID = 'team-groups'
const STORAGE_MODE = 'gb-team-groups:mode' // 'project' | 'team'
const STORAGE_GROUP = (key) => `gb-team-groups:group:${key}`

// ---------------------------------------------------------------------------
// Data: org-chart.json + fallback
// ---------------------------------------------------------------------------
async function loadOrgChart() {
  try {
    // Try org-chart.json — it's the source of truth for project teams
    const resp = await host.request('fs.read', { path: '~/gearbox/workforce-budget/org-chart.json' })
    if (resp?.content) return JSON.parse(resp.content)
  } catch {}
  try {
    // Fallback: hermes project list via gateway
    const projects = await host.request('projects.list', {})
    if (projects?.length) return { fallback: true, projects }
  } catch {}
  return null
}

function normalizeGroups(data) {
  if (!data) return []
  // Fallback: projects list
  if (data.fallback) {
    return data.projects.map(p => ({
      key: p.slug,
      label: p.name,
      agents: [],
      count: 0,
    }))
  }
  const groups = []
  // C-Suite first (fleet)
  if (data.fleet?.c_suite?.length) {
    groups.push({
      key: 'csuite',
      label: 'C-Suite',
      agents: data.fleet.c_suite.map(a => ({ id: a.id, display: a.display || a.id, role: a.role })),
      count: data.fleet.c_suite.length,
    })
  }
  // Project teams (keys are like "gaia", "gearbox", pending_teams)
  for (const [slug, team] of Object.entries(data.project_teams || {})) {
    const agents = []
    if (team.orchestrator) agents.push({ id: team.orchestrator.id, display: team.orchestrator.display, role: team.orchestrator.role })
    for (const w of team.working_agents || []) agents.push({ id: w.id, display: w.id, role: w.source })
    groups.push({ key: slug, label: team.project || slug, agents, count: agents.length })
  }
  // Pending teams (not yet created — show as empty)
  for (const slug of data.pending_teams || []) {
    if (!groups.find(g => g.key === slug)) {
      groups.push({ key: slug, label: slug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), agents: [], count: 0 })
    }
  }
  return groups
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------
function Avatar({ profileId, size = 28 }) {
  // Hermes profile avatar path — the gateway serves these; fallback to initial
  const [src, setSrc] = useState(`~/.hermes/profiles/${profileId}/assets/avatar.png`)
  const [error, setError] = useState(false)
  if (error || !profileId) {
    const initial = (profileId || '?')[0]?.toUpperCase()
    return jsx('span', {
      style: {
        width: size, height: size, borderRadius: '50%', background: 'var(--border)', display: 'inline-flex',
        alignItems: 'center', justifyContent: 'center', fontSize: size * 0.45, flex: `0 0 ${size}px`,
        color: 'var(--muted-foreground)', border: `1px solid var(--border)`,
      },
      children: initial,
    })
  }
  return jsx('img', {
    src, alt: '', width: size, height: size,
    style: { width: size, height: size, borderRadius: '50%', objectFit: 'cover', flex: `0 0 ${size}px`, border: '1px solid var(--border)' },
    onError: () => setError(true),
  })
}

function GroupHeader({ label, count, expanded, onToggle, groupKey }) {
  return jsx('button', {
    type: 'button',
    'aria-expanded': String(expanded),
    'data-group': groupKey,
    onClick: onToggle,
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } },
    style: {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
      padding: '9px 10px', cursor: 'pointer', background: 'transparent', border: 'none',
      color: 'var(--foreground)', textAlign: 'left', fontSize: '0.82rem', fontWeight: 600,
    },
    children: jsxs('span', {
      style: { display: 'flex', gap: 7, alignItems: 'center' },
      children: [
        jsx('span', { style: { transition: 'transform 150ms ease', display: 'inline-block', transform: expanded ? 'none' : 'rotate(-90deg)', width: 14, textAlign: 'center' }, children: '▾' }),
        jsx('span', { children: label }),
        jsx('span', { style: { fontSize: '0.72rem', color: 'var(--muted-foreground)', fontWeight: 400 }, children: `${count}` }),
      ],
    }),
  })
}

function AgentRow({ agent }) {
  // Map agent id to profile dir for avatar — best-effort
  const profileId = agent.id || agent.display
  return jsxs('div', {
    style: { display: 'flex', alignItems: 'center', gap: 9, padding: '5px 10px 5px 12px', fontSize: '0.82rem', color: 'var(--foreground)' },
    children: [
      jsx(Avatar, { profileId, size: 26 }),
      jsx('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, children: agent.display || agent.id }),
    ],
  })
}

function CenteredScotty() {
  return jsxs('div', {
    style: { textAlign: 'center', padding: '16px 10px 10px', borderBottom: '1px solid var(--border)' },
    children: [
      // Use a data URL or profile avatar — the desktop gateway resolves profile asset paths
      jsxs('div', {
        style: { width: 52, height: 52, borderRadius: '50%', margin: '0 auto 7px', background: 'var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, border: '2px solid var(--border)' },
        children: [], // avatar img inserted via Avatar logic if desired; keep lightweight for v1
      }),
      jsx('div', { style: { fontSize: '0.9rem', fontWeight: 700, color: 'var(--foreground)' }, children: 'Scotty' }),
      jsx('div', { style: { fontSize: '0.7rem', color: 'var(--muted-foreground)' }, children: 'You · Orchestrator' }),
    ],
  })
}

// ---------------------------------------------------------------------------
// Main plugin component — renders into the sidebar slot
// ---------------------------------------------------------------------------
function TeamGroupsPanel() {
  const [groups, setGroups] = useState([])
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(STORAGE_MODE) || 'team' } catch { return 'team' }
  })
  const [collapsed, setCollapsed] = useState(() => {
    const m = {}
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k?.startsWith('gb-team-groups:group:')) m[k.replace('gb-team-groups:group:', '')] = localStorage.getItem(k) === 'true'
      }
    } catch {}
    return m
  })

  useEffect(() => {
    loadOrgChart().then(data => { if (data) setGroups(normalizeGroups(data)) })
  }, [])

  function toggleGroup(key) {
    const next = !collapsed[key]
    setCollapsed(c => ({ ...c, [key]: next }))
    try { localStorage.setItem(STORAGE_GROUP(key), String(next)) } catch {}
  }
  function toggleMode() {
    const next = mode === 'team' ? 'project' : 'team'
    setMode(next)
    try { localStorage.setItem(STORAGE_MODE, next) } catch {}
  }

  // mode === 'project' — fall back to native Project grouping (don't override)
  if (mode === 'project') {
    return jsxs('div', {
      style: { padding: '10px 12px', fontSize: '0.8rem', color: 'var(--muted-foreground)' },
      children: [
        jsx('button', {
          type: 'button', onClick: toggleMode,
          style: { border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', padding: '6px 10px', borderRadius: 8, fontSize: '0.78rem', cursor: 'pointer' },
          children: jsxs('span', { children: ['By ', jsx('b', { children: 'Project' }), ' ↔ By Team'] }),
        }),
        jsx('div', { style: { marginTop: 10, fontSize: '0.76rem' }, children: 'Native Projects grouping (By Project). Switch to By Team for org-chart groups.' }),
      ],
    })
  }

  if (!groups.length) {
    return jsx('div', { style: { padding: '10px 12px', fontSize: '0.8rem', color: 'var(--muted-foreground)' }, children: 'No teams yet — Tribble will populate org-chart.json as agents are created.' })
  }

  return jsxs('div', {
    style: { border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', background: 'var(--card)' },
    children: [
      // Scotty centered at top
      jsx(CenteredScotty, {}),
      // Mode chip
      jsxs('div', {
        style: { padding: '8px 10px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
        children: [
          jsx('span', { style: { fontSize: '0.66rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted-foreground)' }, children: 'By Team — org-chart.json' }),
          jsx('button', {
            type: 'button', onClick: toggleMode,
            style: { border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted-foreground)', padding: '4px 8px', borderRadius: 6, fontSize: '0.72rem', cursor: 'pointer' },
            children: 'By Project ↔ By Team',
          }),
        ],
      }),
      // Group list — C-Suite already first via normalizeGroups
      ...groups.map(g => jsxs('div', {
        style: { borderTop: '1px solid var(--border)' },
        children: [
          jsx(GroupHeader, { label: g.label, count: g.count, expanded: !collapsed[g.key], groupKey: g.key, onToggle: () => toggleGroup(g.key) }),
          !collapsed[g.key] && jsxs('div', { style: { padding: '2px 0 6px' }, children: g.agents.length ? g.agents.map(a => jsx(AgentRow, { agent: a }, a.id)) : [jsx('div', { style: { padding: '6px 12px', fontSize: '0.78rem', color: 'var(--muted-foreground)', fontStyle: 'italic' }, children: 'No agents yet' })] }),
        ],
      }, g.key)),
    ],
  })
}

// ---------------------------------------------------------------------------
// Plugin registration
// ---------------------------------------------------------------------------
export default {
  id: ID,
  name: 'Team Groups',
  register(ctx) {
    // Render in the sidebar — use the navigation area so it replaces/augments the DM list
    // The exact area key depends on Hermes version; try NAV first, fall back to composer top
    try {
      ctx.register({ id: 'team-groups-nav', area: 'sidebar', render: () => jsx(TeamGroupsPanel, {}) })
    } catch {
      ctx.register({ id: 'team-groups-nav', area: 'navigation', render: () => jsx(TeamGroupsPanel, {}) })
    }
  },
}
