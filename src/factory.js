'use strict';
/**
 * Gearbox Factory (P1–P3, t_a763373c) — robot arms + QA conveyor for all harnesses.
 *
 * The factory runs ONE reproducible job shape in any supported harness:
 *
 *     verify → budget guard → route (advisory) → [ implement → machine gate
 *               → independent review → revision ] ×N ≤ maxReviews → ledger
 *
 * Per step it writes ledger rows through the SAME contract as the Hermes
 * delegation hook (`v2-hook` writer, enforced:true — the factory wraps the
 * spawn, the model did not choose to log). The harness's own sessions also
 * call the gearbox MCP tools inside the harness (model-chosen rows,
 * enforced:false, fixed task_ids) — that is what proves the host wiring is
 * live, per kirk-v2 P1/P2 acceptance and Kendall's PR #2 question.
 *
 * Honest boundaries (mirrors kirk-v2 §4/§7 and hosts/README.md):
 *   - A harness's card stays DRAFT until its own install→verify→ledger trace
 *     runs. `factory status` reports exactly what is proven, nothing more.
 *   - Route results are ADVISORY; the host runs its own pinned model.
 *   - The meter sees EnMaaS-routed spend only. Factory cost numbers are
 *     estimates from measured tokens × published list prices (unknown ≠ zero).
 *   - ChatGPT desktop Chat mode is out (unproven GUI surface);
 *     chatgpt-desktop wiring rides the shared ~/.codex/config.toml Codex side.
 *
 * CLI:
 *   node src/factory.js status
 *   node src/factory.js jobs
 *   node src/factory.js trace --harness <id> [--job factory_selfcheck]
 *        [--max-reviews 3] [--max-spend 0.50] [--traces-root DIR]
 *        [--budget-dir DIR] [--ledger PATH] [--client-check-only] (no)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const { JOBS } = require('./factory_job.js');
const { callTool, ctxFromOptions, toolBudgetStatus, toolVerify } = require('./mcp.js');
const {
  CONTRACT_VERSION, LEDGER_SCHEMA_VERSION, readLedgerRows, scrubTask, validateRow
} = require('./contract.js');
const { spawnLogged } = require('./proc_run.js');
const registry = require('./adapters/registry.js');

const DEFAULT_TRACES_ROOT = path.join(__dirname, '..', 'hosts', 'traces');
const MAX_REVIEWS_DEFAULT = 3;
const MAX_SPEND_DEFAULT = 0.5;

// List-price table (per benchmarks.md "list_price_reference"; EnMaaS invoice
// may differ — estimates only, never billed figures).
const PRICE_TABLE = {
  'rits/zai-org/glm-5-3': { in: 1.2, cached_in: 0.12, out: 4.0 },
  'claude-haiku-5-5': { in: 0.1, cached_in: 0.1, out: 0.5 },
  default: { in: 1.2, cached_in: 0.12, out: 4.0 }, // unknown model: GLM-list assumption, flagged below
};

function priceFor(model) {
  return PRICE_TABLE[model] || PRICE_TABLE.default;
}

/** Estimate cost from token usage (list prices; source: benchmarks.md). */
function estimateCost(model, usage) {
  if (!usage) return null;
  const p = priceFor(model);
  const uncached = Math.max(0, (usage.input_tokens || 0) - (usage.cached_input_tokens || usage.cache_read_input_tokens || 0));
  const cached = usage.cached_input_tokens || usage.cache_read_input_tokens || 0;
  const out = usage.output_tokens || 0;
  const cost = (uncached / 1e6) * p.in + (cached / 1e6) * p.cached_in + (out / 1e6) * p.out;
  return { cost_usd: +cost.toFixed(6), basis: 'estimated', source: `list prices (${PRICE_TABLE[model] ? model : 'default/GLM assumption'}) × measured tokens` };
}

// --- budget guard -----------------------------------------------------------

/** Guard a spawn. blocks on registration, monthly cap, or per-trace cap. */
function budgetGuard(status, traceSpendUsd, maxSpendUsd) {
  const reasons = [];
  const registration = status.enmaas_registration;
  if (!registration || !registration.registered) {
    reasons.push({ code: 'NOT_REGISTERED', detail: `register at ${registration ? registration.register_url : 'https://harness-configs-b6ab21.pages.redhat.com/'} before activating the factory` });
  }
  if (status.budget) {
    const limit = parseFloat(status.budget.total_monthly_limit_usd);
    const spentReported = parseFloat(status.budget.total_spent_usd);
    const spentLedger = status.ledger_enmaas_routed_mtd_usd;
    const effSpent = Math.max(isFinite(spentReported) ? spentReported : 0, isFinite(spentLedger) ? spentLedger : 0);
    if (isFinite(limit) && effSpent >= limit) {
      reasons.push({ code: 'MONTHLY_CAP', detail: `metered/reported spend ${effSpent.toFixed(2)} >= cap ${limit.toFixed(2)} — stop admitting chargeable work` });
    }
  } else {
    reasons.push({ code: 'NO_BASELINE', detail: 'budget_status has no baseline — refusing chargeable work rather than guessing' });
  }
  if (typeof traceSpendUsd === 'number' && traceSpendUsd >= maxSpendUsd) {
    reasons.push({ code: 'TRACE_CAP', detail: `trace spend ${traceSpendUsd.toFixed(4)} >= per-trace cap ${maxSpendUsd.toFixed(2)}` });
  }
  return { ok: reasons.length === 0, reasons, meter_scope_note: status.meter_scope_note || null };
}

// --- factory hook ledger row (v2-hook writer — same provenance as Hermes) ---

function hookRow(opts, ctx) {
  const { taskId, taskClass, label, client, agent, model, provider, loe, cost, ok, error } = opts;
  const scrubbed = scrubTask(label || 'factory_step');
  const safeTask = scrubbed.ok ? scrubbed.value : `[scrubbed:${scrubbed.code}]`;
  const knownCost = cost && typeof cost.cost_usd === 'number';
  const line = {
    ts: new Date().toISOString(),
    task_id: taskId,
    task_class: taskClass,
    task: safeTask,
    client,
    agent: agent || 'factory',
    contract_version: CONTRACT_VERSION,
    schema_version: LEDGER_SCHEMA_VERSION,
    enforced: true, // v2-hook writer: the factory wraps the spawn (hook provenance)
    model: model || undefined,
    provider: provider || undefined,
    loe: loe || undefined,
    cost_usd: knownCost ? cost.cost_usd : null,
    cost_basis: knownCost ? cost.basis : 'unknown',
    latency_ms: typeof opts.latency_ms === 'number' ? opts.latency_ms : null,
    ok: ok !== false,
    error: error || undefined,
  };
  for (const k of Object.keys(line)) if (line[k] === undefined) delete line[k];
  if (!scrubbed.ok) line.error = `task label scrubbed (${scrubbed.code}) — secret-shaped text never reaches the ledger`;
  const v = validateRow(line, 'v2-hook', ctx.clientsFile);
  if (!v.ok) {
    const minimal = {
      ts: line.ts, task_id: taskId, task_class: taskClass,
      task: `[ledger-contract-reject:${v.code}]`, client,
      agent: agent || 'factory', contract_version: CONTRACT_VERSION,
      schema_version: LEDGER_SCHEMA_VERSION, enforced: true,
      cost_usd: null, cost_basis: 'unknown', ok: ok !== false, error: `full row rejected (${v.code})`,
    };
    return { row: minimal, contract_reject: v.code };
  }
  return { row: line, contract_reject: null };
}

function appendRows(rows, ctx) {
  const written = [];
  try {
    fs.mkdirSync(path.dirname(ctx.ledgerPath), { recursive: true });
    const isNew = !fs.existsSync(ctx.ledgerPath);
    for (const r of rows) {
      fs.appendFileSync(ctx.ledgerPath, JSON.stringify(r.row) + '\n');
      written.push({ task_id: r.row.task_id, enforced: r.row.enforced, contract_reject: r.contract_reject || null });
    }
    if (isNew) { try { fs.chmodSync(ctx.ledgerPath, 0o600); } catch (e) { /* best effort */ } }
  } catch (e) {
    return { ok: false, error: String(e.message || e), written };
  }
  return { ok: true, written };
}

function leadgerRowsFor(traceId, ctx) {
  const lr = readLedgerRows(ctx.ledgerPath);
  const rows = lr.ok ? lr.rows.filter((r) => typeof r.task_id === 'string' && r.task_id.startsWith(traceId)) : [];
  return rows.map((r) => ({ task_id: r.task_id, client: r.client, enforced: r.enforced, cost_usd: r.cost_usd, cost_basis: r.cost_basis, agent: r.agent || null, ok: r.ok }));
}

// (typo-proof alias)
const ledgerRowsFor = leadgerRowsFor;

// --- process runner ---------------------------------------------------------
// spawnLogged lives in src/proc_run.js (shared with adapters — no circular imports).

// --- job runner helpers -----------------------------------------------------

/**
 * Child-process env for machine checks: process.env plus per-spawn overrides.
 * A value of `undefined` REMOVES the key — the machine gate uses this to scrub
 * inherited NODE_TEST_CONTEXT (an outer test runner makes node:test skip
 * running files and exit 0 on every build — a vacuous gate pass; t_3b07a964).
 */
function spawnEnv(env) {
  const e = { ...process.env };
  for (const k of Object.keys(env || {})) {
    if (env[k] === undefined) delete e[k];
    else e[k] = env[k];
  }
  return e;
}

function machineRunner(jobDir, spawnFactory) {
  const work = path.join(jobDir, 'work');
  return {
    jobDir,
    workDir: work,
    exists: (p) => { try { return fs.existsSync(p); } catch (e) { return false; } },
    readFile: (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return ''; } },
    writeFile: (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t, 'utf8'); },
    runText: (cmd, cwd, env) => spawnFactory(cmd, cwd, env),
  };
}

/** Parse a reviewer verdict: file first, then last JSON-looking blob in text. */
function parseVerdict(jobDir, iter, text) {
  const file = path.join(jobDir, 'review', `verdict_${iter}.json`);
  let raw = null;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { /* fall through */ }
  let parsed = null;
  if (raw) { try { parsed = JSON.parse(raw); } catch (e) { parsed = null; } }
  if (!parsed && text) {
    const blobs = (text.match(/\{[^{}]*"verdict"[\s\S]*?\}/g) || []);
    for (const blob of blobs.reverse()) { try { parsed = JSON.parse(blob); break; } catch (e) { /* keep looking */ } }
  }
  if (!parsed || typeof parsed !== 'object') return { parse_ok: false, verdict: 'REVISE', findings: [{ id: 'V0', requirement: 'R1', severity: 'major', evidence: `reviewer verdict unparseable (no valid JSON at ${file} or in reply) — failing closed` }], checks: {} };
  const verdict = parsed.verdict === 'PASS' ? 'PASS' : parsed.verdict === 'REVISE' ? 'REVISE' : 'REVISE';
  const findings = Array.isArray(parsed.findings) ? parsed.findings.map((f) => ({
    id: String(f && f.id || 'F?'), requirement: String(f && f.requirement || ''), severity: String(f && f.severity || 'major'), evidence: String(f && f.evidence || f && f.summary || '').slice(0, 300),
  })) : [];
  if (verdict !== 'PASS' && findings.length === 0) {
    findings.push({ id: 'V0', requirement: '', severity: 'major', evidence: 'REVISE without findings — failing closed with a synthetic finding' });
  }
  return { parse_ok: Boolean(raw || parsed), verdict, findings, checks: parsed.checks && typeof parsed.checks === 'object' ? parsed.checks : {} };
}

// --- the trace --------------------------------------------------------------

async function runTrace(opts) {
  const {
    harness, jobId = 'factory_selfcheck', ctxOptions = {},
    tracesRoot = process.env.GEARBOX_TRACES_ROOT || DEFAULT_TRACES_ROOT,
    maxReviews = MAX_REVIEWS_DEFAULT, maxSpendUsd = MAX_SPEND_DEFAULT,
    timeoutMs = 900000, sessionsAllowed,
  } = opts;

  const job = JOBS[jobId];
  if (!job) return { ok: false, error: `unknown job ${jobId}` };
  const adapter = registry.get(harness);
  if (!adapter) return { ok: false, error: `unknown harness ${harness} (not in adapters/registry)` };

  // Refuse unwired harnesses up front — a refusal is not a trace.
  const avail = adapter.availability();
  if (!avail.installed) {
    return { ok: false, verdict: 'NOT_INSTALLED', error: `harness ${harness} not installed on this machine: ${avail.detail}`, honest_refusal: true };
  }

  const ctx = ctxFromOptions(ctxOptions);
  ctx.client = harness; // the factory speaks AS this harness's client id

  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const traceId = `gbt_${harness}_${stamp}_${Math.random().toString(36).slice(2, 6)}`;
  const jobDir = path.join(tracesRoot, harness, traceId);
  for (const d of [jobDir, path.join(jobDir, 'work'), path.join(jobDir, 'review'), path.join(jobDir, 'wiring'), path.join(jobDir, 'logs')]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const trace = {
    trace_id: traceId, harness, job: jobId,
    started_at: new Date().toISOString(),
    contract_version: CONTRACT_VERSION,
    adapter: { id: adapter.id, display: adapter.display, capabilities: adapter.capabilities },
    seeded_gap_note: job.seeded_gap_note,
    steps: [], spend_by_basis: { estimated: 0, measured: 0, unknown: 0 }, ledger_proofs: [],
    verdict: null, acceptance: null, honest_boundaries: null,
  };
  const step = (s) => { trace.steps.push(s); return s; };
  const addSpend = (costObs) => {
    if (costObs && typeof costObs.cost_usd === 'number') trace.spend_by_basis[costObs.basis in trace.spend_by_basis ? costObs.basis : 'unknown'] += costObs.cost_usd;
    else trace.spend_by_basis.unknown += 0;
  };
  const observedSpend = () => trace.spend_by_basis.estimated + trace.spend_by_basis.measured;

  const spawnFactory = async (cmdLine, cwd, env) => {
    const parts = Array.isArray(cmdLine) ? cmdLine
      : (cmdLine.includes(' ') ? cmdLine.split(' ').filter(Boolean) : [cmdLine]);
    const r = await spawnLogged(parts[0], parts.slice(1), { cwd, env: spawnEnv(env), timeoutMs: 60000, logFile: path.join(jobDir, 'logs', `machine_${Date.now()}.log`) });
    return { status: r.status, output: r.stdout };
  };

  try {
    // Step 1 — verify (through the shared MCP core, as this harness's client).
    const verify = toolVerify({}, ctx);
    const sV = step({ kind: 'verify', label: `gearbox.verify as ${harness}`, status: verify.ok ? 'ok' : 'REFUSED', detail: JSON.stringify(verify.checks) });
    if (!verify.ok) {
      trace.verdict = 'REFUSED_VERIFY';
      writeArtifacts(jobDir, trace, ctx);
      return { ok: false, verdict: 'REFUSED_VERIFY', trace, traceId, jobDir };
    }

    // Step 2 — budget guard.
    const budget = toolBudgetStatus({}, ctx);
    const g0 = budgetGuard(budget, 0, maxSpendUsd);
    step({ kind: 'budget', label: 'budget guard (pre-spawn)', status: g0.ok ? 'ok' : 'BLOCKED', detail: JSON.stringify({ reasons: g0.reasons, ledger_mtd: budget.ledger_enmaas_routed_mtd_usd, cap: budget.budget && budget.budget.total_monthly_limit_usd }) });
    if (!g0.ok) {
      trace.verdict = 'BLOCKED_BUDGET';
      writeArtifacts(jobDir, trace, ctx);
      return { ok: false, verdict: 'BLOCKED_BUDGET', trace, traceId, jobDir };
    }

    // Step 3 — advisory route for both session kinds (recorded, host keeps its own model).
    const routeImpl = callTool('gearbox.route', { task_class: job.route_classes.implement, complexity: 2 }, ctx);
    const routeRev = callTool('gearbox.route', { task_class: job.route_classes.review, complexity: 2 }, ctx);
    step({ kind: 'route', label: 'advisory route (implement + review)', status: 'ok', detail: JSON.stringify({ implement: routeImpl.decision, review: routeRev.decision, advisory_note: routeImpl.advisory_note }) });

    // Step 4 — adapter wiring (per-trace, clean-room, generated).
    const prep = adapter.prepare({ jobDir, traceId, ctx, repoRoot: path.join(__dirname, '..') });
    step({ kind: 'wire', label: `adapter wiring (${adapter.id})`, status: prep.ok ? 'ok' : 'FAILED', detail: JSON.stringify(prep) });
    if (!prep.ok) {
      trace.verdict = 'WIRING_FAILED';
      writeArtifacts(jobDir, trace, ctx);
      return { ok: false, verdict: 'WIRING_FAILED', trace, traceId, jobDir };
    }

    // Sessions.
    const runner = machineRunner(jobDir, spawnFactory);
    const withToolsNote = (b) => (typeof adapter.toolsNote === 'function' ? `${b}\n${adapter.toolsNote(ctx)}` : b);
    let revisions = 0;
    let final = null;
    for (let iter = 1; iter <= maxReviews; iter++) {
      // Budget guard before EVERY chargeable spawn pair.
      const bNow = toolBudgetStatus({}, ctx);
      const g = budgetGuard(bNow, observedSpend(), maxSpendUsd);
      step({ kind: 'budget', label: `budget guard (iteration ${iter})`, status: g.ok ? 'ok' : 'BLOCKED', detail: JSON.stringify({ reasons: g.reasons, observed_spend_usd: +observedSpend().toFixed(6) }) });
      if (!g.ok) {
        trace.verdict = 'BLOCKED_BUDGET';
        step({ kind: 'budget', label: `budget guard (iteration ${iter})`, status: 'BLOCKED', detail: JSON.stringify(g.reasons) });
        writeArtifacts(jobDir, trace, ctx);
        return { ok: false, verdict: 'BLOCKED_BUDGET', trace, traceId, jobDir };
      }

      // --- worker session (implementation or revision)
      const isRevision = iter > 1;
      if (isRevision) revisions += 1;
      const role = isRevision ? 'revise' : 'implement';
      const workerLabel = `${harness} factory trace: ${role} (iter ${iter})`;
      const workerTaskId = `${traceId}_${role}_hook_${iter}`;
      const modelTaskId = `${traceId}_${role}_model_${iter}`;
      const brief = withToolsNote(isRevision
        ? job.revisionBrief({ jobId, id: traceId, jobDir, iter, findings: (final && final.findings) || [], ledgerStepTaskId: modelTaskId, stepLabel: workerLabel })
        : job.workerBrief({ jobId, id: traceId, jobDir, ledgerStepTaskId: modelTaskId, stepLabel: workerLabel }));
      const briefFile = path.join(jobDir, 'logs', `brief_${role}_${iter}.md`);
      fs.writeFileSync(briefFile, brief, 'utf8');

      const sessionBudget = maxSpendUsd - observedSpend();
      const workRes = await adapter.runSession({
        role, brief, briefFile, cwd: path.join(jobDir, 'work'), jobDir, traceId, ctx,
        timeoutMs, spendRoomUsd: Math.max(0.05, sessionBudget),
      });
      addSpend(workRes.costObservation);
      const hook = hookRow({
        taskId: workerTaskId, taskClass: job.route_classes.implement, label: workerLabel,
        client: harness, agent: `factory:${role}`, model: workRes.model, provider: workRes.provider,
        cost: workRes.costObservation, ok: workRes.ok !== false, error: workRes.error || (workRes.timedOut ? 'session timed out' : undefined),
        latency_ms: workRes.latency_ms,
      }, ctx);
      const appendW = appendRows([hook], ctx);
      step({
        kind: 'worker', role, iter, status: workRes.ok ? 'ok' : 'FAILED', engine: workRes.engine,
        model: workRes.model, provider: workRes.provider,
        cost: workRes.costObservation, mcp_evidence: workRes.mcpEvidence || null, hook_row: appendW,
        detail: `brief ${path.basename(briefFile)}; log ${workRes.logBasename || 'n/a'}`,
      });

      // --- machine gate (deterministic ground truth)
      const machine = await job.machineChecks(runner);
      const machineOk = machine.every((m) => m.ok);
      step({ kind: 'machine', iter, status: machineOk ? 'ok' : 'FAILED', detail: JSON.stringify(machine) });

      // --- independent review session (fresh context, sees only files)
      const revLabel = `${harness} factory trace: review (iter ${iter})`;
      const revTaskId = `${traceId}_review_hook_${iter}`;
      const revModelTaskId = `${traceId}_review_model_${iter}`;
      const revBrief = withToolsNote(job.reviewerBrief({ id: traceId, iter, jobDir, ledgerStepTaskId: revModelTaskId, stepLabel: revLabel }));
      const revBriefFile = path.join(jobDir, 'logs', `brief_review_${iter}.md`);
      fs.writeFileSync(revBriefFile, revBrief, 'utf8');
      const revRes = await adapter.runSession({
        role: 'review', brief: revBrief, briefFile: revBriefFile, cwd: jobDir, jobDir, traceId, ctx,
        timeoutMs, spendRoomUsd: Math.max(0.05, maxSpendUsd - observedSpend()),
      });
      addSpend(revRes.costObservation);
      const hookR = hookRow({
        taskId: revTaskId, taskClass: job.route_classes.review, label: revLabel,
        client: harness, agent: 'factory:review', model: revRes.model, provider: revRes.provider,
        cost: revRes.costObservation, ok: revRes.ok !== false, error: revRes.error || (revRes.timedOut ? 'session timed out' : undefined),
        latency_ms: revRes.latency_ms,
      }, ctx);
      const appendR = appendRows([hookR], ctx);
      const verdict = parseVerdict(jobDir, iter, revRes.resultText);
      step({
        kind: 'review', iter, status: revRes.ok ? 'ok' : 'FAILED', engine: revRes.engine,
        verdict: verdict.verdict, parse_ok: verdict.parse_ok, findings: verdict.findings, checks: verdict.checks,
        cost: revRes.costObservation, mcp_evidence: revRes.mcpEvidence || null, hook_row: appendR,
      });

      final = { machineOk, machine, verdict };

      if (machineOk && verdict.verdict === 'PASS') {
        trace.verdict = 'PASS';
        break;
      }
      if (iter === maxReviews) {
        trace.verdict = 'ESCALATE';
        break;
      }
      // Assemble findings for the revision brief: review findings + machine failures.
      const merged = [...verdict.findings];
      for (const m of machine.filter((x) => !x.ok)) {
        merged.push({ id: `M-${m.id}`, requirement: m.id, severity: 'major', evidence: `machine gate: ${m.detail}` });
      }
      final.findings = (final.findings || []).concat(merged);
    }

    // Step — ledger proofs (rows that carry this trace id, any writer).
    trace.ledger_proofs = ledgerRowsFor(traceId, ctx);

    // Acceptance evaluation — against the task's own acceptance shape.
    const workerSteps = trace.steps.filter((s) => s.kind === 'worker');
    const reviewSteps = trace.steps.filter((s) => s.kind === 'review');
    const modelRows = trace.ledger_proofs.filter((r) => r.enforced === false);
    const hookRows = trace.ledger_proofs.filter((r) => r.enforced === true);
    trace.acceptance = {
      worker_harness_sessions: workerSteps.length,
      independent_review_sessions: reviewSteps.length,
      revision_sessions: revisions,
      revision_leg_exercised: revisions >= 1,
      machine_gate_final: final ? final.machineOk : false,
      review_verdict_final: final ? final.verdict.verdict : null,
      final_worker_session_ok: workerSteps.length ? workerSteps[workerSteps.length - 1].status === 'ok' : false,
      final_review_session_ok: reviewSteps.length ? reviewSteps[reviewSteps.length - 1].status === 'ok' : false,
      ledger_rows_total: trace.ledger_proofs.length,
      ledger_rows_model_written_enforced_false: modelRows.length,
      ledger_rows_factory_hook_enforced_true: hookRows.length,
      budget_guard_steps: trace.steps.filter((s) => s.kind === 'budget').length,
      pass: trace.verdict === 'PASS'
        && final && final.machineOk && final.verdict.verdict === 'PASS'
        && workerSteps.length && workerSteps[workerSteps.length - 1].status === 'ok'
        && reviewSteps.length && reviewSteps[reviewSteps.length - 1].status === 'ok'
        && modelRows.length >= 1 // the harness's own model called gearbox tools in-harness
        && hookRows.length >= 1,
    };
    trace.honest_boundaries = {
      what_is_proven: `${harness} ran its own worker + independent reviewer sessions (fresh contexts), reached ${trace.verdict}, and wrote ${trace.ledger_proofs.length} shared-ledger rows (${modelRows.length} model-written enforced:false, ${hookRows.length} factory-wrapped enforced:true) through contract ${CONTRACT_VERSION}.`,
      what_is_not_proven: 'Host-side spend beyond this trace, Chat-mode surfaces, background autonomy, cross-session memory, Windows/Linux.',
      costs: 'Cost numbers are list-price estimates from measured tokens (unknown ≠ zero), not provider billing.',
    };
    writeArtifacts(jobDir, trace, ctx);
    return { ok: trace.verdict === 'PASS' && trace.acceptance.pass, verdict: trace.verdict, trace, traceId, jobDir };
  } catch (e) {
    trace.verdict = 'FACTORY_ERROR';
    trace.error = String(e && e.stack ? e.stack : e).slice(0, 1200);
    writeArtifacts(jobDir, trace, ctx);
    return { ok: false, verdict: 'FACTORY_ERROR', trace, traceId, jobDir };
  }
}

function writeArtifacts(jobDir, trace, ctx) {
  fs.writeFileSync(path.join(jobDir, 'trace.json'), JSON.stringify(trace, null, 2) + '\n', 'utf8');
  const md = renderTraceMd(trace);
  fs.writeFileSync(path.join(jobDir, 'trace.md'), md, 'utf8');
}

function renderTraceMd(trace) {
  const lines = [];
  lines.push(`# Factory trace — ${trace.harness} (${trace.trace_id})`);
  lines.push('');
  lines.push(`- Job: \`${trace.job}\` · Contract: \`${trace.contract_version}\` · Started: ${trace.started_at} (host-local wall clock)`);
  lines.push(`- Verdict: **${trace.verdict}**`);
  lines.push(`- Seed note: ${trace.seeded_gap_note}`);
  lines.push('');
  lines.push('## Steps');
  for (const s of trace.steps) {
    const cost = s.cost && typeof s.cost.cost_usd === 'number' ? ` · $${s.cost.cost_usd.toFixed(4)} (${s.cost.basis})` : '';
    lines.push(`- **${s.kind}${s.iter ? ` #${s.iter}` : ''}** — ${s.status}${cost}${s.engine ? ` · ${s.engine}` : ''}${s.verdict ? ` · review verdict: ${s.verdict}` : ''}`);
  }
  lines.push('');
  if (trace.acceptance) {
    lines.push('## Acceptance (vs the task card: implementation → independent review → revision, proven by worker + review gate + ledger)');
    for (const [k, v] of Object.entries(trace.acceptance)) lines.push(`- ${k}: ${JSON.stringify(v)}`);
    lines.push('');
  }
  if (trace.ledger_proofs && trace.ledger_proofs.length) {
    lines.push('## Ledger proofs (rows carrying this trace id, shared ledger)');
    lines.push('');
    lines.push('| task_id | client | enforced | cost_basis | agent | ok |');
    lines.push('|---|---|---|---|---|---|');
    for (const r of trace.ledger_proofs) lines.push(`| ${r.task_id} | ${r.client} | ${r.enforced} | ${r.cost_basis} | ${r.agent || ''} | ${r.ok} |`);
    lines.push('');
  }
  if (trace.honest_boundaries) {
    lines.push('## Honest boundaries');
    lines.push(`- Proven: ${trace.honest_boundaries.what_is_proven}`);
    lines.push(`- NOT proven: ${trace.honest_boundaries.what_is_not_proven}`);
    lines.push(`- Costs: ${trace.honest_boundaries.costs}`);
  }
  if (trace.spend_by_basis) {
    lines.push('');
    lines.push(`Spend observed (by basis): ${JSON.stringify(trace.spend_by_basis)}`);
  }
  if (trace.error) { lines.push(''); lines.push('## Factory error'); lines.push('```'); lines.push(trace.error); lines.push('```'); }
  return lines.join('\n') + '\n';
}

// --- status -----------------------------------------------------------------

function statusMatrix(opts) {
  const { tracesRoot = DEFAULT_TRACES_ROOT, ctxOptions = {} } = opts || {};
  const ctx = ctxFromOptions(ctxOptions);
  const out = [];
  for (const id of registry.ids()) {
    const a = registry.get(id);
    const avail = a.availability();
    let lastTrace = null;
    const dir = path.join(tracesRoot, id);
    try {
      const traces = fs.readdirSync(dir).filter((d) => d.startsWith('gbt_')).sort();
      for (const t of traces.reverse()) {
        try {
          const tj = JSON.parse(fs.readFileSync(path.join(dir, t, 'trace.json'), 'utf8'));
          lastTrace = { trace_id: tj.trace_id, verdict: tj.verdict, acceptance_pass: tj.acceptance ? tj.acceptance.pass : null, at: tj.started_at };
          break;
        } catch (e) { /* skip broken */ }
      }
    } catch (e) { /* no traces dir */ }
    out.push({
      harness: id, display: a.display, installed: avail.installed, install_detail: avail.detail,
      capabilities: a.capabilities,
      last_trace: lastTrace,
      card: fs.existsSync(path.join(__dirname, '..', 'hosts', `${id}.md`)) ? `hosts/${id}.md` : null,
    });
  }
  return { harnesses: out, ledger: ctx.ledgerPath, budget_dir: ctx.budgetDir };
}

// --- CLI --------------------------------------------------------------------

function cli() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === 'help' || cmd === '--help') return cliUsage();
  if (cmd === 'jobs') {
    const out = {};
    for (const [k, j] of Object.entries(JOBS)) {
      out[k] = { title: j.title, seeded_gap_note: j.seeded_gap_note, checklist: j.checklist.map((c) => `${c.id}: ${c.requirement}`) };
    }
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    return;
  }
  if (cmd === 'status') {
    let tracesRoot = DEFAULT_TRACES_ROOT;
    const i = argv.indexOf('--traces-root'); if (i > -1) tracesRoot = argv[i + 1];
    process.stdout.write(JSON.stringify(statusMatrix({ tracesRoot }), null, 2) + '\n');
    return;
  }
  if (cmd === 'trace') {
    const o = parseFlags(argv.slice(1));
    if (!o.harness) { process.stderr.write('trace: --harness <id> required\n'); process.exitCode = 2; return; }
    runTrace({
      harness: o.harness, jobId: o.job || 'factory_selfcheck',
      ctxOptions: { budgetDir: o['budget-dir'], ledgerPath: o.ledger },
      tracesRoot: o['traces-root'] || DEFAULT_TRACES_ROOT,
      maxReviews: o['max-reviews'] ? parseInt(o['max-reviews'], 10) : MAX_REVIEWS_DEFAULT,
      maxSpendUsd: o['max-spend'] ? parseFloat(o['max-spend']) : MAX_SPEND_DEFAULT,
      timeoutMs: o.timeout ? parseInt(o.timeout, 10) : 900000,
    }).then((r) => {
      process.stdout.write(JSON.stringify({ ok: r.ok, verdict: r.verdict, trace_id: r.traceId, job_dir: r.jobDir, acceptance: r.trace.acceptance || null, steps: (r.trace.steps || []).map((s) => `${s.kind}${s.iter ? '#' + s.iter : ''}:${s.status}`) }, null, 2) + '\n');
      process.exitCode = r.ok ? 0 : (r.verdict === 'PASS' && !r.trace.acceptance ? 0 : 1);
    }).catch((e) => { process.stderr.write(String(e && e.stack ? e.stack : e) + '\n'); process.exitCode = 1; });
    return;
  }
  process.stderr.write(`unknown command ${cmd}\n`); process.exitCode = 2;
}

function parseFlags(list) {
  const o = {};
  for (let i = 0; i < list.length; i += 2) {
    const k = list[i].replace(/^--/, '');
    o[k] = list[i + 1];
  }
  return o;
}

function cliUsage() {
  process.stdout.write(`usage:
  node src/factory.js status [--traces-root DIR]
  node src/factory.js jobs
  node src/factory.js trace --harness <id> [--job factory_selfcheck] [--max-reviews 3]
                            [--max-spend 0.50] [--traces-root DIR] [--budget-dir DIR]
                            [--ledger PATH] [--timeout 900000]

harnesses: ${registry.ids().join(', ')}
environment: GEARBOX_BUDGET_DIR, GEARBOX_LEDGER_PATH, GEARBOX_TRACES_ROOT
`);
}

module.exports = {
  runTrace, statusMatrix, budgetGuard, hookRow, appendRows, ledgerRowsFor,
  parseVerdict, estimateCost, PRICE_TABLE, DEFAULT_TRACES_ROOT,
};

if (require.main === module) cli();
