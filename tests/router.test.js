'use strict';
/**
 * Gearbox router tests — node --test, zero dependencies.
 * 3 smoke tests (original v1 behaviors) + 5 new M3.1 cases.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { routeTask, loadLive, resolveMatrixWinner } = require('../src/router.js');

// --- fixture helpers -------------------------------------------------------
function makeBudgetDir(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-router-'));
  const catalog = overrides.catalog !== undefined ? overrides.catalog : {
    degraded: false,
    models: {
      'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017': { id: 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017', provider: 'enmaas-chat', routing_tier: 'high-volume subs', price_usd_per_mtok: { in: 0.05, out: 0.2 } },
      'rits/zai-org/glm-5-3': { id: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', routing_tier: 'planners', price_usd_per_mtok: { in: 1.2, out: 4.0 } },
      'gpt-6.1-sol': { id: 'gpt-6.1-sol', provider: 'enmaas-responses', routing_tier: 'frontier', price_usd_per_mtok: { in: 2.5, out: 10 } }
    }
  };
  const skills = overrides.skills !== undefined ? overrides.skills : {
    // Vocabulary mirrors the live Compass MCP catalog (2026-12-07): skill
    // entities with name + derived tags, not the old doc-search hits.
    skills: [
      { name: 'extract-decision-options', tags: ['skill', 'plm'] },
      { name: 'generate-status-report', tags: ['skill', 'plm'] },
      { name: 'red-hat-diagnostics', tags: ['skill', 'security', 'monitoring'] }
    ]
  };
  const modes = overrides.modes !== undefined ? overrides.modes : {
    model_loe_matrix: { matrix: {
      pm_triage: { winner: 'DeepSeek:low ($0.0001, 1.5s)', alternates: [] },
      ops_summary: { winner: 'GLM-5-3:low ($0.0003, 3.0s)', alternates: [] },
      sec_check: { winner: 'GLM-5-3:low ($0.0004)', alternates: [] }
    } }
  };
  const files = { 'live-catalog.json': catalog, 'live-skills.json': skills, 'modes.json': modes };
  for (const [name, obj] of Object.entries(files)) {
    if (obj === null) continue; // skip = missing file
    const p = path.join(dir, name);
    fs.writeFileSync(p, JSON.stringify(obj));
    fs.chmodSync(p, overrides.perms || 0o600);
  }
  return dir;
}

// --- 3 smoke tests (original v1 behaviors must still hold) -----------------

test('smoke 1: pm_triage routes to DeepSeek Flash low via enmaas-chat', () => {
  const r = routeTask('pm_triage', 1, 100, { budgetDir: makeBudgetDir() });
  assert.strictEqual(r.model, 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017');
  assert.strictEqual(r.provider, 'enmaas-chat');
  assert.strictEqual(r.loe, 'low');
});

test('smoke 2: ops_summary and sec_check route to GLM-5-3 low', () => {
  const dir = makeBudgetDir();
  for (const tc of ['ops_summary', 'sec_check']) {
    const r = routeTask(tc, 2, 100, { budgetDir: dir });
    assert.strictEqual(r.model, 'rits/zai-org/glm-5-3');
    assert.strictEqual(r.provider, 'enmaas-chat');
    assert.strictEqual(r.loe, 'low');
  }
});

test('smoke 3: complexity>=4 with headroom>10% escalates to gpt-6.1-sol medium', () => {
  const r = routeTask('ops_summary', 4, 50, { budgetDir: makeBudgetDir() });
  assert.strictEqual(r.model, 'gpt-6.1-sol');
  assert.strictEqual(r.provider, 'enmaas-responses');
  assert.strictEqual(r.loe, 'medium');
  assert.match(r.reason, /escalated \(complexity 4, headroom 50%\)/);
});

// --- 5 new M3.1 cases ------------------------------------------------------

test('new 1: return shape includes model/provider/loe/skills_used/reason (live data)', () => {
  const r = routeTask('pm_triage', 1, 100, { budgetDir: makeBudgetDir() });
  assert.deepStrictEqual(Object.keys(r).sort(), ['loe', 'model', 'provider', 'reason', 'skills_used']);
  assert.ok(typeof r.reason === 'string' && r.reason.length > 0);
  // reason cites the matrix winner and catalog price tier
  assert.match(r.reason, /matrix winner DeepSeek:low/);
  assert.match(r.reason, /\$0\.05\/mtok in/);
  assert.ok(Array.isArray(r.skills_used));
});

test('new 2: degraded flag in live-catalog.json → static fallback, flagged in reason', () => {
  const dir = makeBudgetDir({ catalog: { degraded: true, models: { 'gpt-6.1-sol': { provider: 'enmaas-responses' } } } });
  const r = routeTask('ops_summary', 2, 100, { budgetDir: dir });
  assert.strictEqual(r.model, 'rits/zai-org/glm-5-3'); // static matrix pick
  assert.match(r.reason, /degraded flag set/);
});

test('new 3: non-0600 perms on live-catalog.json → static fallback, flagged in reason', () => {
  const dir = makeBudgetDir({ perms: 0o644 });
  const r = routeTask('pm_triage', 1, 100, { budgetDir: dir });
  assert.strictEqual(r.model, 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017');
  assert.match(r.reason, /bad perms 0644/);
  assert.deepStrictEqual(r.skills_used, []); // skills snapshot also untrusted
});

test('new 4: skills_used pulled from live-skills.json per task class', () => {
  const dir = makeBudgetDir();
  assert.ok(routeTask('pm_triage', 1, 100, { budgetDir: dir }).skills_used.includes('extract-decision-options'));
  const ops = routeTask('ops_summary', 1, 100, { budgetDir: dir }).skills_used;
  assert.ok(ops.includes('generate-status-report'));
  const sec = routeTask('sec_check', 1, 100, { budgetDir: dir }).skills_used;
  assert.ok(sec.includes('red-hat-diagnostics'));
  assert.ok(!sec.includes('extract-decision-options'));
});

test('new 5: unknown task class falls back to pm_triage default; matrix winner parsing is exact', () => {
  const dir = makeBudgetDir();
  const r = routeTask('nonexistent_class', 2, 100, { budgetDir: dir });
  assert.strictEqual(r.model, 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017');
  const live = loadLive(dir);
  assert.deepStrictEqual(resolveMatrixWinner('ops_summary', live.matrix), {
    model: 'rits/zai-org/glm-5-3', loe: 'low', winnerText: 'GLM-5-3:low ($0.0003, 3.0s)'
  });
  assert.strictEqual(resolveMatrixWinner('nope', live.matrix), null);
});

// --- 4 Compass MCP cases (2026-12-07 live-MCP migration) --------------------

test('compass 1: compass_lookup class routes to GLM-5-3 low — never DeepSeek', () => {
  const r = routeTask('compass_lookup', 1, 100, { budgetDir: makeBudgetDir() });
  assert.strictEqual(r.model, 'rits/zai-org/glm-5-3');
  assert.strictEqual(r.provider, 'enmaas-chat');
  assert.strictEqual(r.loe, 'low');
  assert.match(r.reason, /Compass MCP tool-use floor/);
});

test('compass 2: options.compassCalls floors a DeepSeek pick to GLM-5-3 low', () => {
  const dir = makeBudgetDir();
  const plain = routeTask('pm_triage', 1, 100, { budgetDir: dir });
  assert.strictEqual(plain.model, 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017'); // without the flag
  const live = routeTask('pm_triage', 1, 100, { budgetDir: dir, compassCalls: true });
  assert.strictEqual(live.model, 'rits/zai-org/glm-5-3');
  assert.strictEqual(live.provider, 'enmaas-chat');
  assert.strictEqual(live.loe, 'low');
  assert.match(live.reason, /floored to GLM:low for live Compass MCP calls/);
});

test('compass 3: the floor never blocks upward escalation', () => {
  const r = routeTask('compass_lookup', 4, 50, { budgetDir: makeBudgetDir() });
  assert.strictEqual(r.model, 'gpt-6.1-sol');
  assert.strictEqual(r.loe, 'medium');
  assert.match(r.reason, /escalated \(complexity 4, headroom 50%\)/);
});

test('compass 4: complex pm_triage gating reaches the returned pick (regression)', () => {
  // complexity 5 + headroom 5% (no escalation): the gating block must move
  // the RESULT, not just the reason — the pre-Compass code built result
  // before gating and silently dropped the model change.
  const r = routeTask('pm_triage', 5, 5, { budgetDir: makeBudgetDir() });
  assert.strictEqual(r.model, 'rits/zai-org/glm-5-3');
  assert.strictEqual(r.loe, 'medium');
  assert.match(r.reason, /gated to GLM:low\/medium for complex pm_triage/);
});
