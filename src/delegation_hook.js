'use strict';
/**
 * Gearbox Delegation Hook (M3.2) — wraps the delegate path with routing.
 *
 * Before any delegation, call routeTask() to pick model + LoE + skills from
 * the live snapshots, spawn the worker with those choices, and append a line
 * to ledger.jsonl with skills_checked / skills_used / cost / latency plus the
 * chosen model / LoE / reason.
 *
 * Usage:
 *   const { withDelegation } = require('../src/delegation_hook.js');
 *   const result = await withDelegation({
 *     taskClass: 'ops_summary',
 *     complexity: 2,
 *     headroomPct: 80,
 *     task: 'Summarize yesterday\'s ops pings',
 *     delegate: async ({ model, provider, loe, skills_used, reason }) => {
 *       // spawn the sub-agent here with the routed choices
 *       return { ok: true, output: '...', cost_usd: 0.004, latency_ms: 1200 };
 *     },
 *     ledgerPath: '/path/to/ledger.jsonl',   // optional
 *     budgetDir: '/path/to/budget'           // optional
 *   });
 *
 * The ledger line shape (one JSON object per line):
 *   { ts, task_id, task_class, task, model, provider, loe, reason,
 *     skills_checked, skills_used, cost_usd, latency_ms, ok, error }
 *
 * Never throws on routing/ledger failure — the delegate call itself always
 * runs (with static-fallback routing) so delegation is never blocked by the
 * router. Unknown cost/latency are recorded as null, never 0.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { routeTask } = require('./router.js');

const DEFAULT_LEDGER = path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl');

/** All skill names the router considered (the full live snapshot, best effort). */
function skillsChecked(budgetDir) {
  // routeTask already loads the snapshot; re-derive the checked list cheaply
  // via the router's own loader so checked/used come from the same source.
  try {
    const { loadLive } = require('./router.js');
    const live = loadLive(budgetDir);
    if (live.skillsOk && Array.isArray(live.skills.skills)) {
      return live.skills.skills.map((s) => s && s.name).filter(Boolean);
    }
  } catch (e) { /* best effort */ }
  return [];
}

/**
 * Route + delegate + log. Returns
 * { taskId, decision: {model, provider, loe, skills_used, reason},
 *   skills_checked, result, ledgerLine, ledgerPath }.
 */
async function withDelegation(opts) {
  const {
    taskClass = 'pm_triage',
    complexity = 1,
    headroomPct = 100,
    task = '',
    delegate,                       // async fn(spawnCtx) -> {output, cost_usd, latency_ms, ...}
    ledgerPath = process.env.GEARBOX_LEDGER_PATH || DEFAULT_LEDGER,
    budgetDir,
    taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  } = opts;

  if (typeof delegate !== 'function') {
    throw new TypeError('withDelegation: delegate must be an async function');
  }

  // 1. Route BEFORE spawning (never blocks: routeTask degrades gracefully).
  const t0 = Date.now();
  const decision = routeTask(taskClass, complexity, headroomPct, { budgetDir });
  const routingLatencyMs = Date.now() - t0;
  const checked = skillsChecked(budgetDir);

  // 2. Spawn with the routed choices.
  let result = null;
  let ok = true;
  let error = null;
  try {
    result = await delegate({
      model: decision.model,
      provider: decision.provider,
      loe: decision.loe,
      skills_used: decision.skills_used,
      reason: decision.reason,
      task
    });
  } catch (e) {
    ok = false;
    error = String(e && e.message ? e.message : e);
  }

  // 3. Ledger line — unknown ≠ zero: missing cost/latency are null.
  const line = {
    ts: new Date().toISOString(),
    task_id: taskId,
    task_class: taskClass,
    task,
    model: decision.model,
    provider: decision.provider,
    loe: decision.loe,
    reason: decision.reason,
    skills_checked: checked,
    skills_used: decision.skills_used,
    routing_latency_ms: routingLatencyMs,
    cost_usd: result && typeof result.cost_usd === 'number' ? result.cost_usd : null,
    latency_ms: result && typeof result.latency_ms === 'number' ? result.latency_ms : null,
    ok,
    error
  };
  try {
    fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
    fs.appendFileSync(ledgerPath, JSON.stringify(line) + '\n');
  } catch (e) {
    // Ledger failure must not lose the delegation — surface in return value.
    line.ledger_error = String(e && e.message ? e.message : e);
  }

  return { taskId, decision, skills_checked: checked, result, ledgerLine: line, ledgerPath };
}

module.exports = { withDelegation, skillsChecked, DEFAULT_LEDGER };
