'use strict';
/**
 * Delegation hook tests (M3.2) — node --test, zero dependencies.
 * Mock delegation: delegate fn is a stub; verify routing, ledger lines, and
 * failure handling.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { withDelegation, skillsChecked } = require('../src/delegation_hook.js');

// Reuse the router test fixture shape.
function makeBudgetDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-dh-'));
  const catalog = {
    degraded: false,
    models: {
      'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017': { provider: 'enmaas-chat', routing_tier: 'high-volume subs', price_usd_per_mtok: { in: 0.05, out: 0.2 } },
      'rits/zai-org/glm-5-3': { provider: 'enmaas-chat', routing_tier: 'planners', price_usd_per_mtok: { in: 1.2, out: 4.0 } },
      'gpt-6.1-sol': { provider: 'enmaas-responses', routing_tier: 'frontier', price_usd_per_mtok: { in: 2.5, out: 10 } }
    }
  };
  const skills = { skills: [
    // Vocabulary mirrors the live Compass MCP catalog (2026-12-07).
    { name: 'extract-decision-options', tags: ['skill', 'plm'] },
    { name: 'generate-status-report', tags: ['skill', 'plm'] },
    { name: 'red-hat-diagnostics', tags: ['skill', 'security', 'monitoring'] }
  ] };
  const modes = { model_loe_matrix: { matrix: {
    pm_triage: { winner: 'DeepSeek:low ($0.0001, 1.5s)' },
    ops_summary: { winner: 'GLM-5-3:low ($0.0003, 3.0s)' },
    sec_check: { winner: 'GLM-5-3:low ($0.0004)' }
  } } };
  for (const [name, obj] of Object.entries({ 'live-catalog.json': catalog, 'live-skills.json': skills, 'modes.json': modes })) {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
    fs.chmodSync(path.join(dir, name), 0o600);
  }
  return dir;
}

function ledgerPath() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gb-ledger-')), 'ledger.jsonl');
}

test('hook 1: mock delegation routes before spawn and passes choices to delegate', async () => {
  const dir = makeBudgetDir();
  const lp = ledgerPath();
  let received = null;
  const out = await withDelegation({
    taskClass: 'ops_summary', complexity: 2, headroomPct: 100,
    task: 'summarize ops pings', budgetDir: dir, ledgerPath: lp,
    delegate: async (ctx) => { received = ctx; return { output: 'ok', cost_usd: 0.004, latency_ms: 1200 }; }
  });
  assert.strictEqual(received.model, 'rits/zai-org/glm-5-3');
  assert.strictEqual(received.provider, 'enmaas-chat');
  assert.strictEqual(received.loe, 'low');
  assert.match(received.reason, /matrix winner GLM-5-3:low/);
  assert.ok(Array.isArray(received.skills_used));
  assert.strictEqual(out.decision.model, 'rits/zai-org/glm-5-3');
});

test('hook 2: ledger.jsonl gets a line with model/LoE/reason/skills_checked/skills_used/cost/latency', async () => {
  const dir = makeBudgetDir();
  const lp = ledgerPath();
  await withDelegation({
    taskClass: 'sec_check', complexity: 1, headroomPct: 100,
    task: 'scan for secrets', budgetDir: dir, ledgerPath: lp, taskId: 't-sec-1',
    delegate: async () => ({ output: 'clean', cost_usd: 0.0012, latency_ms: 340 })
  });
  const lines = fs.readFileSync(lp, 'utf8').trim().split('\n').map(JSON.parse);
  assert.strictEqual(lines.length, 1);
  const l = lines[0];
  assert.strictEqual(l.task_id, 't-sec-1');
  assert.strictEqual(l.model, 'rits/zai-org/glm-5-3');
  assert.strictEqual(l.loe, 'low');
  assert.match(l.reason, /GLM-5-3:low/);
  assert.deepStrictEqual(l.skills_used, ['red-hat-diagnostics']);
  assert.ok(l.skills_checked.length >= 3);
  assert.ok(l.skills_checked.includes('extract-decision-options'));
  assert.strictEqual(l.cost_usd, 0.0012);
  assert.strictEqual(l.latency_ms, 340);
  assert.strictEqual(l.ok, true);
  assert.strictEqual(l.error, null);
});

test('hook 3: escalation flows through the hook (complexity>=4, headroom>10%)', async () => {
  const dir = makeBudgetDir();
  const lp = ledgerPath();
  const out = await withDelegation({
    taskClass: 'ops_summary', complexity: 4, headroomPct: 50,
    task: 'quarterly rollup', budgetDir: dir, ledgerPath: lp,
    delegate: async () => ({ output: 'done', cost_usd: 0.02, latency_ms: 5000 })
  });
  assert.strictEqual(out.decision.model, 'gpt-6.1-sol');
  assert.strictEqual(out.decision.loe, 'medium');
  assert.match(out.decision.reason, /escalated \(complexity 4, headroom 50%\)/);
  const l = JSON.parse(fs.readFileSync(lp, 'utf8').trim());
  assert.strictEqual(l.model, 'gpt-6.1-sol');
  assert.strictEqual(l.loe, 'medium');
});

test('hook 4: delegate failure still logs (ok:false, error set, cost/latency null not 0)', async () => {
  const lp = ledgerPath();
  const out = await withDelegation({
    taskClass: 'pm_triage', complexity: 1, headroomPct: 100,
    task: 'triage inbox', budgetDir: makeBudgetDir(), ledgerPath: lp,
    delegate: async () => { throw new Error('spawn blew up'); }
  });
  assert.strictEqual(out.result, null);
  const l = JSON.parse(fs.readFileSync(lp, 'utf8').trim());
  assert.strictEqual(l.ok, false);
  assert.match(l.error, /spawn blew up/);
  assert.strictEqual(l.cost_usd, null); // unknown ≠ zero
  assert.strictEqual(l.latency_ms, null);
  assert.ok(l.model && l.loe); // routing still recorded
});

test('hook 5: missing budget dir → static-fallback routing, delegation still runs, empty skills', async () => {
  const lp = ledgerPath();
  const out = await withDelegation({
    taskClass: 'ops_summary', complexity: 2, headroomPct: 100,
    task: 'fallback run', budgetDir: '/nonexistent/gb-budget', ledgerPath: lp,
    delegate: async () => ({ output: 'ran anyway' })
  });
  assert.strictEqual(out.decision.model, 'rits/zai-org/glm-5-3'); // static matrix
  assert.deepStrictEqual(out.decision.skills_used, []);
  assert.deepStrictEqual(out.skills_checked, []);
  const l = JSON.parse(fs.readFileSync(lp, 'utf8').trim());
  assert.match(l.reason, /live catalog unusable: missing/);
  assert.strictEqual(l.ok, true);
});

test('hook 6: multiple delegations append one line each, in order', async () => {
  const dir = makeBudgetDir();
  const lp = ledgerPath();
  for (const tc of ['pm_triage', 'ops_summary', 'sec_check']) {
    await withDelegation({
      taskClass: tc, complexity: 1, headroomPct: 100, task: `task-${tc}`,
      budgetDir: dir, ledgerPath: lp,
      delegate: async () => ({ output: 'ok', cost_usd: 0.001, latency_ms: 100 })
    });
  }
  const lines = fs.readFileSync(lp, 'utf8').trim().split('\n').map(JSON.parse);
  assert.strictEqual(lines.length, 3);
  assert.deepStrictEqual(lines.map((l) => l.task_class), ['pm_triage', 'ops_summary', 'sec_check']);
  assert.strictEqual(lines[0].model, 'rits/deepseek-ai/DeepSeek-V4.1-Flash-1017');
  assert.strictEqual(lines[1].model, 'rits/zai-org/glm-5-3');
});
