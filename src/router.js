'use strict';
/**
 * Gearbox Router (M3.1) — live-catalog + matrix driven model/LoE selection.
 *
 * Inputs (from the live budget dir, default ~/.hermes/workforce-budget,
 * override with GEARBOX_BUDGET_DIR or the options object):
 *   - live-catalog.json  (EnMaaS live models: provider, price tier, routing tier)
 *   - live-skills.json   (Compass skill snapshot)
 *   - modes.json         (model_loe_matrix — winner/alternates per task class)
 *
 * Invariants:
 *   - Catalog/skills files must be mode 0600; a wrong mode or missing file
 *     means the snapshot is untrusted → fall back to the static matrix.
 *   - degraded === true in live-catalog.json → do not trust the live snapshot,
 *     fall back to static matrix picks and say so in `reason`.
 *   - Scotty's pin (Muse-Spark-Open) is never a swap target.
 *   - Return shape: {model, provider, loe, skills_used, reason}
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULT_BUDGET_DIR = path.join(os.homedir(), '.hermes', 'workforce-budget');

// Static fallback matrix (ROUTER_SPEC.md v1.1) — used when live data is
// missing, degraded, or fails the 0600 guard.
// 2026-12-09: DeepSeek-V4.1-Flash removed ahead of the EnMaaS sunset;
// pm_triage winner is GLM-5-3:low, verified on the M3.3 fixtures
// (10/10 suite, t6 3->9, t9 9->10; eval/results.json 2026-12-09).
const MATRIX = {
  pm_triage: { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low', reason: 'GLM-5-3:low — 10/10 pm_triage suite 2026-12-09 (DeepSeek sunset)' },
  ops_summary: { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low', reason: 'GLM-5-3:low — 0.81 conf' },
  sec_check: { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low', reason: 'GLM:low most reliable for secrets' },
  // Live Compass MCP calls (query-catalog-entities / ESS / knowledge-base)
  // drive interactive tool-use — the reliability tier, never the cheap seats.
  compass_lookup: { model: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', loe: 'low', reason: 'GLM:low — live Compass MCP tool-use floor' }
};
const ESCALATION = { model: 'gpt-6.1-sol', provider: 'enmaas-responses', loe: 'medium' };

// Matrix winner strings ("GLM-5-3:low ($0.0003 ...)") → concrete model ids.
// deepseek removed 2026-12-09 (EnMaaS sunset): a stale "DeepSeek:*" winner no
// longer resolves and falls back to the static GLM picks above.
const FAMILY_TO_MODEL = {
  glm: 'rits/zai-org/glm-5-3',
  'gpt-6-luna': 'gpt-6-luna',
  'gpt-6.1-sol': 'gpt-6.1-sol'
};

// Cheap-seat models that must never run live Compass MCP tool-use.
// DeepSeek-V4.1-Flash was removed here at the EnMaaS sunset (2026-12-09).
const CHEAP_SEATS = ['gpt-6-luna'];

// Task-class → Compass skill keyword hints (matched against live-skills.json).
// Vocabulary grounded in the live MCP catalog (93 skills, 2026-12-07):
// names like extract-decision-options, analyze-wsjf-rice, generate-epics-
// from-brief, generate-status-report, generate-retro-summary, red-hat-
// diagnostics; tags like security/monitoring/validation (categories).
const TASK_SKILL_HINTS = {
  pm_triage: ['decision', 'wsjf', 'rice', 'epic', 'story', 'planning', 'stakeholder', 'recommendation'],
  ops_summary: ['status-report', 'retro', 'summary', 'metrics', 'velocity', 'capacity', 'activity-log', 'sprint'],
  sec_check: ['security', 'compliance', 'validation', 'monitoring'],
  compass_lookup: ['skill', 'compass', 'mcp', 'plm', 'ai-hub', 'diagnostics']
};

function expandTilde(p) {
  if (p && p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Read a JSON file, enforcing the 0600 invariant. Returns {ok, data, error}. */
function readGuardedJson(file) {
  let st;
  try {
    st = fs.statSync(file);
  } catch (e) {
    return { ok: false, error: `missing: ${path.basename(file)}` };
  }
  if ((st.mode & 0o777) !== 0o600) {
    return { ok: false, error: `bad perms 0${(st.mode & 0o777).toString(8)} (want 0600): ${path.basename(file)}` };
  }
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    return { ok: false, error: `unparseable: ${path.basename(file)}` };
  }
}

/** Read plain JSON (no 0600 guard — for policy data that carries no secrets). */
function readPlainJson(file) {
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    return { ok: false };
  }
}

/** Load catalog + skills + matrix. Never throws; degrades gracefully. */
function loadLive(budgetDir) {
  const dir = expandTilde(budgetDir || process.env.GEARBOX_BUDGET_DIR || DEFAULT_BUDGET_DIR);
  const cat = readGuardedJson(path.join(dir, 'live-catalog.json'));
  const skills = readGuardedJson(path.join(dir, 'live-skills.json'));
  // modes.json is policy (no secrets) — read without the 0600 guard.
  let modes = { ok: false };
  try {
    modes = { ok: true, data: JSON.parse(fs.readFileSync(path.join(dir, 'modes.json'), 'utf8')) };
  } catch (e) { /* matrix stays null → static fallback */ }
  // Magic Onboarding artifacts (same policy-data class as modes.json):
  // router-reference-table.json (fresh availability × benchmarks) and
  // skills-activation-map.json (task class → skills).
  const refTable = readPlainJson(path.join(dir, 'router-reference-table.json'));
  const actMap = readPlainJson(path.join(dir, 'skills-activation-map.json'));

  return {
    dir,
    catalogOk: cat.ok && !cat.data.degraded,
    catalog: cat.ok ? cat.data : null,
    catalogError: cat.ok ? (cat.data.degraded ? 'degraded flag set' : null) : cat.error,
    skillsOk: skills.ok,
    skills: skills.ok ? skills.data : null,
    matrix: modes.ok && modes.data.model_loe_matrix ? modes.data.model_loe_matrix.matrix : null,
    referenceTable: refTable.ok ? refTable.data : null,
    activationMap: actMap.ok ? actMap.data : null
  };
}


/** Resolve the matrix winner for a task class to {model, loe, winnerText}. */
function resolveMatrixWinner(taskClass, matrix) {
  const cell = matrix && matrix[taskClass];
  if (!cell || typeof cell.winner !== 'string') return null;
  const m = cell.winner.match(/^([A-Za-z0-9.\-]+):(low|medium|high)/);
  if (!m) return null;
  const family = m[1].toLowerCase();
  const familyKey = Object.keys(FAMILY_TO_MODEL).find(
    (k) => family.indexOf(k) === 0 || k.indexOf(family) === 0
  );
  if (!familyKey) return null;
  return { model: FAMILY_TO_MODEL[familyKey], loe: m[2], winnerText: cell.winner };
}

/** Pick skills relevant to a task class from the live snapshot. */
function pickSkills(taskClass, skillsSnapshot) {
  if (!skillsSnapshot || !Array.isArray(skillsSnapshot.skills)) return [];
  const hints = TASK_SKILL_HINTS[taskClass] || [];
  const seen = new Set();
  const out = [];
  for (const s of skillsSnapshot.skills) {
    if (!s || !s.name) continue;
    const hay = `${s.name} ${(s.tags || []).join(' ')}`.toLowerCase();
    if (hints.some((h) => hay.includes(h)) && !seen.has(s.name)) {
      seen.add(s.name);
      out.push(s.name);
    }
  }
  return out;
}

/**
 * Route a task. Legacy signature routeTask(taskClass, complexity, headroomPct)
 * plus optional options: { budgetDir }. Returns
 * {model, provider, loe, skills_used, reason}.
 */
function routeTask(taskClass, complexity = 1, headroomPct = 100, options = {}) {
  const live = loadLive(options.budgetDir);
  const base = { ...(MATRIX[taskClass] || MATRIX.pm_triage) };

  // Trust live picks only when the catalog snapshot is clean (0600, not degraded).
  if (live.catalogOk) {
    const winner = resolveMatrixWinner(taskClass, live.matrix);
    if (winner) {
      const cat = live.catalog.models && live.catalog.models[winner.model];
      if (cat && cat.provider) {
        base.model = winner.model;
        base.provider = cat.provider;
        base.loe = winner.loe;
        const price = (cat.price_usd_per_mtok || {}).in;
        base.reason = `matrix winner ${winner.winnerText} (catalog: ${cat.routing_tier || 'no routing tier'}${price != null ? `, $${price}/mtok in` : ''})`;
      } else {
        base.reason += ` [matrix winner ${winner.model} not in live catalog — static fallback]`;
      }
    }
  } else if (live.catalogError) {
    base.reason += ` [live catalog unusable: ${live.catalogError} — reference-table then static fallback]`;
  }

  // Reference-table tier (Magic Onboarding): when the live catalog is unusable,
  // the Router reference table — model availability × industry benchmarks,
  // refreshed at onboarding — is fresher than the static matrix. Used only
  // for rows with a usable availability; sunset rows never route.
  if (!live.catalogOk && live.referenceTable) {
    const row = live.referenceTable.task_classes
      ? live.referenceTable.task_classes[taskClass] : null;
    if (row && row.model && !['sunset', 'unknown'].includes(row.availability)) {
      base.model = row.model;
      base.provider = row.provider || base.provider;
      base.loe = row.loe || base.loe;
      base.reason = `${taskClass}: router-reference-table.json winner (${row.availability} availability) — ${row.winner_text}`;
    }
  }

  // Compass MCP floor (2026-12-07): a route that will drive live Compass MCP
  // calls (options.compassCalls, or the compass_lookup class) never drops
  // below GLM-5-3:low — interactive tool-use over the live catalog needs the
  // reliability tier, not the cheap seats (Luna; DeepSeek removed 2026-12-09).
  // Escalation above the floor still applies unchanged.
  const compassCalls = options.compassCalls === true || taskClass === 'compass_lookup';
  if (compassCalls && CHEAP_SEATS.includes(base.model)) {
    const glm = live.catalogOk && live.catalog.models && live.catalog.models[FAMILY_TO_MODEL.glm];
    base.model = FAMILY_TO_MODEL.glm;
    base.provider = glm ? glm.provider : 'enmaas-chat';
    base.loe = 'low';
    base.reason += ' -> floored to GLM:low for live Compass MCP calls (tool-use reliability)';
  }

  // Result is built after gating/flooring so every adjustment above is
  // reflected in the returned pick (the pre-Compass version built it
  // earlier, which silently dropped the pm_triage gating changes).
  const result = {
    model: base.model,
    provider: base.provider,
    loe: base.loe,
    skills_used: live.skillsOk
      ? pickSkills(taskClass, live.skills)
      : (live.activationMap && live.activationMap.tasks && live.activationMap.tasks[taskClass]
        ? live.activationMap.tasks[taskClass].skills || []
        : []),
    reason: base.reason
  };

  // Escalation rule (ROUTER_SPEC v1): complexity>=4 AND headroom>10%.
  if (complexity >= 4 && headroomPct > 10) {
    const esc = live.catalogOk && live.catalog.models && live.catalog.models[ESCALATION.model];
    result.model = ESCALATION.model;
    result.provider = esc ? esc.provider : ESCALATION.provider;
    result.loe = ESCALATION.loe;
    result.reason = `${base.reason} -> escalated (complexity ${complexity}, headroom ${headroomPct}%)`;
  }
  return result;
}

module.exports = { routeTask, loadLive, resolveMatrixWinner, pickSkills, MATRIX, TASK_SKILL_HINTS, DEFAULT_BUDGET_DIR, readGuardedJson };

