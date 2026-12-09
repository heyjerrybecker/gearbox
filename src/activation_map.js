'use strict';
/**
 * Skills activation map — task class → skills, built at Magic Onboarding.
 *
 * Reviews the Associate's personal skills library for the detected harness
 * and distills it into the artifact the Router Agent routes skills from:
 *   ~/.hermes/workforce-budget/skills-activation-map.json
 *
 * Sources, honestly graded (priority order):
 *   1. live-skills.json — the live Compass MCP snapshot (trusted: 0600 +
 *      not degraded), usually refreshed by scripts/compass_skills_snapshot.py.
 *   2. live snapshot attempt — when missing and online is allowed, onboarding
 *      runs that script once (COMPASS_NO_KEYCHAIN honored).
 *   3. local library walk — the harness's own skills dirs + the repo skills
 *      (every installed Hermes skill, Claude Code skills, … whichever exist).
 *
 * Matching uses the router's TASK_SKILL_HINTS vocabulary (single source of
 * truth — exported by src/router.js) so the map and router.describe one
 * dialect. Unmatched skills are kept in `unmapped`, never dropped silently.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { TASK_SKILL_HINTS, readGuardedJson } = require('./router');

const SCHEMA_VERSION = 1;

const TASK_LABELS = {
  pm_triage: 'Planning, triage & product decisions',
  ops_summary: 'Ops summaries, status & retros',
  sec_check: 'Security checks & compliance',
  compass_lookup: 'Compass/catalog tooling & diagnostics',
};

/** Candidate personal-skill roots for a harness (checked for existence). */
function localSkillRoots(harness, repoRoot) {
  const home = os.homedir();
  const perHarness = {
    hermes: [path.join(home, '.hermes', 'skills'), path.join(home, '.hermes', 'profiles')],
    'claude-code': [path.join(home, '.claude', 'skills')],
    codex: [path.join(home, '.codex', 'skills')],
    opencode: [path.join(home, '.config', 'opencode', 'skills'), path.join(home, '.local', 'share', 'opencode', 'skills')],
    goose: [path.join(home, '.config', 'goose', 'skills')],
    'chatgpt-desktop': [],
    pi: [path.join(home, '.pi', 'skills')],
    unknown: [],
  };
  const roots = [...(perHarness[harness] || [])];
  // repo-shipped skills are always part of the personal library once cloned
  roots.push(path.join(repoRoot, 'skills'));
  return roots.filter((r) => {
    try { return fs.existsSync(r); } catch (e) { return false; }
  });
}

/** Extremely tolerant SKILL.md frontmatter scrape (name + description). */
function parseSkillMd(file) {
  try {
    const text = fs.readFileSync(file, 'utf8').slice(0, 4000);
    const fm = text.split(/^---\s*$/m);
    const block = fm.length >= 3 ? fm[1] : text; // first frontmatter block or raw head
    const kv = {};
    for (const line of block.split('\n')) {
      const m = line.match(/^([A-Za-z_-]+):\s*(.*)$/);
      if (m && !kv[m[1].toLowerCase()]) kv[m[1].toLowerCase()] = m[2].trim().replace(/^["']|["']$/g, '');
    }
    return {
      name: kv.name || path.basename(path.dirname(file)),
      title: kv.description ? kv.description.slice(0, 160) : null,
      tags: (kv.labels || kv.categories || '')
        .split(/[,[]/).map((s) => s.replace(/[\]"']/g, '').trim()).filter(Boolean).slice(0, 6),
    };
  } catch (e) { return null; }
}

/** Walk every skills root and collect SKILL.md-derived skills. */
function collectLocalSkills(harness, repoRoot, rootsOverride) {
  const out = [];
  const seen = new Set();
  const roots = rootsOverride || localSkillRoots(harness, repoRoot);
  for (const root of roots) {
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { continue; }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith('.') || ent.name === '__pycache__') continue;
      const skillMd = path.join(root, ent.name, 'SKILL.md');
      if (!fs.existsSync(skillMd)) continue; // profiles/ root: only nested skill dirs
      const parsed = parseSkillMd(skillMd);
      if (!parsed || seen.has(parsed.name)) continue;
      seen.add(parsed.name);
      out.push({ ...parsed, source: root });
    }
  }
  return out;
}

/** Map skills onto task classes via the router hint vocabulary. */
function matchClasses(skills) {
  const tasks = {};
  for (const cls of Object.keys(TASK_SKILL_HINTS)) tasks[cls] = { label: TASK_LABELS[cls] || cls, skills: [] };
  const matched = [];
  const unmapped = [];
  for (const s of skills) {
    const hay = `${s.name} ${(s.title || '')} ${(s.tags || []).join(' ')}`.toLowerCase();
    const classes = Object.entries(TASK_SKILL_HINTS)
      .filter(([, hints]) => hints.some((h) => hay.includes(h)))
      .map(([cls]) => cls);
    if (classes.length) {
      matched.push({ ...s, matched_classes: classes });
      for (const cls of classes) tasks[cls].skills.push(s.name);
    } else {
      unmapped.push(s.name);
    }
  }
  return { tasks, matched, unmapped };
}

/**
 * Build the activation map. opts:
 * { budgetDir, repoRoot, harness, online, noKeychain, rootsOverride? }
 * Returns the written map object.
 */
function buildActivationMap(opts) {
  const budgetDir = expandTilde(opts.budgetDir || process.env.GEARBOX_BUDGET_DIR
    || path.join(os.homedir(), '.hermes', 'workforce-budget'));
  const repoRoot = opts.repoRoot || path.join(__dirname, '..');
  const harness = opts.harness || 'unknown';

  const fromSnapshot = (s) => s.map((x) => ({
    name: x.name, title: x.title || null, tags: x.tags || [], source: 'live-skills.json',
  }));

  // 1. live snapshot (trusted) → 2. attempt refresh → 3. local walk
  let snap = readGuardedJson(path.join(budgetDir, 'live-skills.json'));
  let source = 'compass-mcp (live-skills.json)';
  let skills = [];
  if (snap.ok && Array.isArray(snap.data.skills)) {
    skills = fromSnapshot(snap.data.skills);
  } else {
    if (opts.online) {
      try {
        const env = { ...process.env };
        if (opts.noKeychain) env.COMPASS_NO_KEYCHAIN = '1';
        spawnSync('python3', [path.join(repoRoot, 'scripts', 'compass_skills_snapshot.py'),
          '--out', path.join(budgetDir, 'live-skills.json')], {
          env, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'],
        });
        snap = readGuardedJson(path.join(budgetDir, 'live-skills.json'));
      } catch (e) { /* degrade to local walk */ }
    }
    if (snap.ok && Array.isArray(snap.data.skills)) {
      source = 'compass-mcp (refreshed this run)';
      skills = fromSnapshot(snap.data.skills);
    } else {
      source = `local harness skills walk (${harness})`;
      skills = collectLocalSkills(harness, repoRoot, opts.rootsOverride);
    }
  }

  const { tasks, matched, unmapped } = matchClasses(skills);
  const map = {
    schema_version: SCHEMA_VERSION,
    generated_at: new Date().toISOString(),
    purpose: 'Task class → skill activation map for the Router Agent: what skills to activate for which kind of work. Consumed by src/router.js when live-skills.json is unusable.',
    harness,
    source,
    counts: {
      total_skills: skills.length,
      mapped: matched.length,
      unmapped: unmapped.length,
      task_classes: Object.keys(tasks).length,
    },
    tasks,
    skills: matched,
    unmapped,
    hint_vocabulary: TASK_SKILL_HINTS,
  };

  fs.mkdirSync(budgetDir, { recursive: true });
  fs.writeFileSync(path.join(budgetDir, 'skills-activation-map.json'),
    JSON.stringify(map, null, 2) + '\n', 'utf8');
  return map;
}

/** Load the map (policy data — no 0600 guard needed). */
function loadActivationMap(budgetDir) {
  const dir = expandTilde(budgetDir || process.env.GEARBOX_BUDGET_DIR
    || path.join(os.homedir(), '.hermes', 'workforce-budget'));
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(path.join(dir, 'skills-activation-map.json'), 'utf8')) };
  } catch (e) {
    return { ok: false, error: `unreadable: skills-activation-map.json (${String(e.message).slice(0, 80)})` };
  }
}

function expandTilde(p) {
  if (p && p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

module.exports = { buildActivationMap, loadActivationMap, collectLocalSkills, matchClasses, TASK_LABELS };
