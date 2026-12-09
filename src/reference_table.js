'use strict';
/**
 * Router Agent reference table — model availability × industry benchmarks.
 *
 * Built during Magic Onboarding (t_c830adb8) so the Router Agent has a
 * data-backed model/LoE/Skills routing table out of the box:
 *
 *   1. MODEL AVAILABILITY — a trusted live-catalog.json (0600, not degraded)
 *      is the source ("availability: live"). When missing/stale and we are
 *      allowed online, onboarding runs scripts/catalog_refresh.py first.
 *   2. INDUSTRY BENCHMARKS — the published master table in
 *      workforce-budget/benchmarks.md (compiled 2026-12-01 from live /v1/models
 *      + web research) is parsed for context/params/benchmarks/price/tier.
 *   3. ROUTING MATRIX — task-class winners from modes.json (model_loe_matrix)
 *      resolved to concrete model ids with evidence strings.
 *   4. SKILL PACKAGES — per-task-class skills from the activation map, when
 *      provided.
 *
 * Output: router-reference-table.json in the budget dir (NO secrets, so it is
 * deliberately readable policy data like modes.json — the 0600 guard stays on
 * the raw snapshots it is derived from). src/router.js consults it as the
 * middle tier of truth: live catalog > reference table > static matrix.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { resolveMatrixWinner, MATRIX } = require('./router');

const SCHEMA_VERSION = 1;

// Canonical ids for master-table display names (families the router can act on)
const CANONICAL = [
  { match: /glm-?5/i, id: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat' },
  { match: /gpt-6\.1[\s-]?sol/i, id: 'gpt-6.1-sol', provider: 'enmaas-responses' },
  { match: /gpt-6[\s-]?luna/i, id: 'gpt-6-luna', provider: 'enmaas-responses' },
  { match: /muse[\s-]?spark/i, id: 'rits/meta-models/Muse-Spark-Open-816B-A42B-NVFP4', provider: 'enmaas-chat' },
  { match: /claude-(?:haiku|sonnet|opus)-[\d.]+/i, id: null, provider: 'enmaas-anthropic' },
  { match: /deepseek/i, id: 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017', provider: 'enmaas-chat', sunset: 'removed 2026-12-09 ahead of EnMaaS sunset (ROUTER_SPEC v1.1)' },
];

function readGuardedJson(file) {
  let st;
  try {
    st = fs.statSync(file);
  } catch (e) {
    return { ok: false, error: `missing: ${path.basename(file)}` };
  }
  if ((st.mode & 0o777) !== 0o600) {
    return { ok: false, error: `bad perms 0${(st.mode & 0o777).toString(8)} (want 0600)` };
  }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && data.degraded) return { ok: false, error: 'degraded flag set', data };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: `unparseable: ${path.basename(file)}` };
  }
}

function readPlainJson(file) {
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    return { ok: false, error: `unreadable: ${path.basename(file)}` };
  }
}

/** Parse the "## Master benchmark table" rows from benchmarks.md. */
function parseBenchmarksMd(md) {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => /^##\s+Master benchmark table/i.test(l));
  if (start < 0) return [];
  const rows = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^##\s/.test(lines[i])) break;
    const line = lines[i].trim();
    if (!line.startsWith('|') || /^[\s|:=-]+$/.test(line)) continue;
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (cells.length < 7 || /^model$/i.test(cells[0])) continue;
    const canon = CANONICAL.find((c) => c.match.test(cells[0]));
    rows.push({
      display: cells[0].replace(/`/g, ''),
      context: cells[1] || 'n/p',
      params: cells[2] || 'n/p',
      key_benchmarks: cells[3] || 'n/p',
      price_usd_per_1m: cells[4] || 'n/p',
      routing_tier: cells[5] || 'n/p',
      notes: cells[6] || '',
      model_id: canon && canon.id ? canon.id : cells[0].replace(/`/g, '').toLowerCase(),

      provider: canon ? canon.provider : 'unknown',
      sunset: canon && canon.sunset ? canon.sunset : null,
    });
  }
  return rows;
}

/**
 * Build the reference table. opts:
 * { budgetDir, repoRoot, online (bool), refreshCatalog (fn|bool)?,
 *   activationMap (object|null), noKeychain (bool) }
 * Writes <budgetDir>/router-reference-table.json and returns it.
 */
function buildReferenceTable(opts) {
  const budgetDir = expandTilde(opts.budgetDir || process.env.GEARBOX_BUDGET_DIR
    || path.join(os.homedir(), '.hermes', 'workforce-budget'));
  const repoRoot = opts.repoRoot || path.join(__dirname, '..');

  // ---- 1. Model availability (live first, refresh once if allowed) -------
  let catalog = readGuardedJson(path.join(budgetDir, 'live-catalog.json'));
  let refreshed = false;
  if (!catalog.ok && opts.online) {
    try {
      const env = { ...process.env };
      if (opts.noKeychain) env.GEARBOX_NO_KEYCHAIN = '1';
      const r = spawnSync('python3', [path.join(repoRoot, 'scripts', 'catalog_refresh.py'),
        '--out', path.join(budgetDir, 'live-catalog.json'),
        '--benchmarks', path.join(repoRoot, 'workforce-budget', 'benchmarks.md')], {
        env, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      refreshed = r.status === 0;
      catalog = readGuardedJson(path.join(budgetDir, 'live-catalog.json'));
    } catch (e) { /* stay offline-graded */ }
  }
  const liveModels = catalog.ok && catalog.data && catalog.data.models ? catalog.data.models : null;

  // ---- 2. Industry benchmarks (published master table) -------------------
  const benchmarksFile = opts.benchmarksFile || path.join(repoRoot, 'workforce-budget', 'benchmarks.md');
  let benchRows = [];
  let caveats = [];
  try {
    const md = fs.readFileSync(benchmarksFile, 'utf8');
    benchRows = parseBenchmarksMd(md);
    const caveatsBlock = md.split(/^##\s+Caveats/m)[1];
    if (caveatsBlock) {
      caveats = caveatsBlock.split('\n')
        .filter((l) => /^\d+\.\s/.test(l.trim()))
        .slice(0, 6)
        .map((l) => l.trim().replace(/^\d+\.\s*/, ''));
    }
  } catch (e) { /* no benchmarks file -> table is availability-only */ }

  // ---- merge models -------------------------------------------------------
  const models = {};
  for (const row of benchRows) {
    const id = row.model_id || row.display;
    const live = liveModels ? liveModels[id] : null;
    models[id] = {
      model_id: id, display: row.display, provider: live ? live.provider : row.provider,
      availability: live ? 'live' : (row.sunset ? 'sunset' : 'published'),
      routing_tier: live && live.routing_tier ? live.routing_tier : row.routing_tier,
      price_usd_per_mtok: live && live.price_usd_per_mtok ? live.price_usd_per_mtok : row.price_usd_per_1m,
      context: row.context, params: row.params, key_benchmarks: row.key_benchmarks,
      notes: row.notes, sunset: row.sunset,
      anchors: { published_benchmarks: 'workforce-budget/benchmarks.md master table' },
    };
  }
  if (liveModels) {
    for (const [id, m] of Object.entries(liveModels)) {
      if (!models[id]) {
        models[id] = {
          model_id: id, display: id, provider: m.provider || 'unknown', availability: 'live',
          routing_tier: m.routing_tier || 'n/p',
          price_usd_per_mtok: m.price_usd_per_mtok || 'n/p',
          context: 'n/p', params: 'n/p', key_benchmarks: 'n/p', notes: '',
          anchors: { live_catalog: 'live-catalog.json (EnMaaS /v1/models)' },
        };
      }
    }
  }

  // ---- 3. Routing matrix winners per task class ---------------------------
  const modes = readPlainJson(path.join(budgetDir, 'modes.json'));
  const matrix = modes.ok && modes.data && modes.data.model_loe_matrix ? modes.data.model_loe_matrix.matrix : null;
  const evidence = modes.ok && modes.data && modes.data.model_loe_matrix ? modes.data.model_loe_matrix.evidence : '';
  const taskClasses = {};
  for (const cls of Object.keys({ ...MATRIX, ...(liveModels ? {} : {}) })) {
    const winner = resolveMatrixWinner(cls, matrix) || null;
    const staticPick = MATRIX[cls];
    const model = winner ? winner.model : staticPick.model;
    const provider = models[model] && models[model].provider ? models[model].provider : staticPick.provider;
    taskClasses[cls] = {
      winner_text: winner ? winner.winnerText : `${cls} static fallback (catalog unusable)`,
      model, provider, loe: winner ? winner.loe : staticPick.loe,
      availability: models[model] ? models[model].availability : 'unknown',
      price_hint: models[model] ? models[model].price_usd_per_mtok : 'unknown',
      skill_package: opts.activationMap && opts.activationMap.tasks && opts.activationMap.tasks[cls]
        ? opts.activationMap.tasks[cls].skills : [],
      evidence: evidence || 'static matrix (ROUTER_SPEC v1.1)',
      escalation: { rule: 'complexity>=4 AND headroom>10%', model: 'gpt-6.1-sol', loe: 'medium' },
      compass_floor: 'GLM-5-3:low for live Compass MCP calls (never the cheap seats)',
    };
  }

  const table = {
    schema_version: SCHEMA_VERSION,
    generated_at: new Date().toISOString(),
    purpose: 'Router Agent (data profile) reference for model/LoE/skills routing — consumed by src/router.js when the live catalog is unusable; single alternative source of truth for published benchmarks.',
    secrets: 'none — public list prices and catalog metadata only; raw 0600 snapshots stay in live-catalog.json/live-skills.json',
    availability_basis: {
      live_catalog: catalog.ok ? 'trusted (0600, not degraded)' : `unusable: ${catalog.error || 'unknown'}`,
      catalog_refresh_attempted: Boolean(refreshed),
      refresh_status: refreshed ? 'refreshed this run' : (opts.online ? 'refresh failed or skipped (offline grading)' : 'offline mode — published benchmarks only'),
    },
    task_classes: taskClasses,
    models,
    caveats,
    provenance: {
      published_benchmarks: 'workforce-budget/benchmarks.md (compiled 2026-12-01 from live /v1/models queries + vendor/third-party published figures — NOT measured on our harness)',
      measured: 'MLflow hermes-budget-trends bench d50aecea ($0.0017 avg cost/task, 12 runs) + M3.3 GLM verification 2026-12-09 (10/10)',
      routing_matrix: modes.ok ? 'workforce-budget/modes.json model_loe_matrix' : 'static matrix (modes.json unreadable)',
    },
  };

  fs.mkdirSync(budgetDir, { recursive: true });
  fs.writeFileSync(path.join(budgetDir, 'router-reference-table.json'),
    JSON.stringify(table, null, 2) + '\n', 'utf8');
  return table;
}

/** Load the table for routing (no 0600 guard — it is policy data, no secrets). */
function loadReferenceTable(budgetDir) {
  const dir = expandTilde(budgetDir || process.env.GEARBOX_BUDGET_DIR
    || path.join(os.homedir(), '.hermes', 'workforce-budget'));
  return readPlainJson(path.join(dir, 'router-reference-table.json'));
}

function expandTilde(p) {
  if (p && p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

module.exports = { buildReferenceTable, loadReferenceTable, parseBenchmarksMd };
