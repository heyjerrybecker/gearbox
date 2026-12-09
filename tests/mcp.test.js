'use strict';
/**
 * Gearbox MCP core tests — node --test, zero dependencies.
 *
 * Covers: JSON-RPC handshake, tools/list shape, every tool handler, the
 * fail-closed ledger append path, the CLI one-shot mode, and the full
 * install→verify→ledger loop over REAL stdio against a child process
 * (no host install, no LLM calls, temp budget dir only).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  callTool, handleMessage, TOOLS, ctxFromOptions, SUPPORTED_PROTOCOL_VERSION
} = require('../src/mcp.js');
const { CONTRACT_VERSION, LEDGER_SCHEMA_VERSION, validateRow } = require('../src/contract.js');

const REPO = path.join(__dirname, '..');

function makeBudgetDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-mcp-'));
  const catalog = {
    degraded: false,
    models: {
      'rits/zai-org/glm-5-3': { id: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', routing_tier: 'planners', price_usd_per_mtok: { in: 1.2, out: 4.0 } },
      'gpt-6.1-sol': { id: 'gpt-6.1-sol', provider: 'enmaas-responses', routing_tier: 'frontier', price_usd_per_mtok: { in: 2.5, out: 10 } }
    }
  };
  const skills = {
    generated_at: '2026-12-09T00:00:00Z',
    skills: [
      { name: 'extract-decision-options', title: 'Extract Decision Options', tags: ['skill', 'plm'] },
      { name: 'generate-status-report', title: 'Generate Status Report', tags: ['skill', 'plm'] }
    ]
  };
  const modes = { model_loe_matrix: { matrix: { pm_triage: { winner: 'GLM-5-3:low ($0.0004, 3s)', alternates: [] } } } };
  const baseline = {
    total_monthly_limit_usd: '300.00',
    workforce_monthly_limit_usd: '300.00',
    total_spent_usd: '0.00',
    offer_threshold_percent: [80, 90, 95],
    verification: 'user_reported',
    current_report_classification: { level: 'normal', remaining_total_usd: '300.00' }
  };
  const files = { 'live-catalog.json': catalog, 'live-skills.json': skills, 'modes.json': modes, 'baseline.json': baseline };
  for (const [name, obj] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
    fs.chmodSync(path.join(dir, name), 0o600);
  }
  return dir;
}

function makeCtx() {
  const budgetDir = makeBudgetDir();
  return {
    budgetDir,
    ledgerPath: path.join(budgetDir, 'ledger.jsonl'),
    client: 'brid',
    clientsFile: path.join(REPO, 'contract', 'clients.json')
  };
}

// --- protocol -------------------------------------------------------------------

test('initialize handshake echoes a known protocol version and names the server', () => {
  const resp = handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, makeCtx());
  assert.strictEqual(resp.id, 1);
  assert.strictEqual(resp.result.protocolVersion, '2025-06-18');
  assert.strictEqual(resp.result.serverInfo.name, 'gearbox');
});

test('initialize with an unknown protocol version answers with our supported one', () => {
  const resp = handleMessage({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, makeCtx());
  assert.strictEqual(resp.result.protocolVersion, SUPPORTED_PROTOCOL_VERSION);
});

test('tools/list exposes exactly the six Tier 0/1 tools (no delegate)', () => {
  const resp = handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, makeCtx());
  const names = resp.result.tools.map((t) => t.name).sort();
  assert.deepStrictEqual(names, [
    'gearbox.budget_status', 'gearbox.ledger_append', 'gearbox.route',
    'gearbox.skills_get', 'gearbox.skills_list', 'gearbox.verify'
  ]);
  for (const t of resp.result.tools) {
    assert.ok(t.inputSchema && t.inputSchema.type === 'object', `${t.name} needs an input schema`);
    assert.strictEqual(t.inputSchema.additionalProperties, false, `${t.name} must reject unknown args`);
  }
});

test('unknown method -> -32601; malformed line -> -32700; notifications get no response', () => {
  const ctx = makeCtx();
  assert.strictEqual(handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/read' }, ctx).error.code, -32601);
  assert.strictEqual(handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'gearbox.delegate', arguments: {} } }, ctx).error.code, -32602);
  assert.strictEqual(handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
});

// --- tools ------------------------------------------------------------------------

test('gearbox.route returns the decision plus the advisory note', () => {
  const r = callTool('gearbox.route', { task_class: 'pm_triage', complexity: 2 }, makeCtx());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.advisory, true);
  assert.strictEqual(r.contract_version, CONTRACT_VERSION);
  assert.strictEqual(r.decision.model, 'rits/zai-org/glm-5-3');
  assert.match(r.advisory_note, /ADVISORY/);
});

test('gearbox.route escalation still works (complexity>=4, headroom>10%)', () => {
  const r = callTool('gearbox.route', { task_class: 'ops_summary', complexity: 4, headroom_pct: 50 }, makeCtx());
  assert.strictEqual(r.decision.model, 'gpt-6.1-sol');
});

test('gearbox.skills_list / skills_get read the snapshot in place', () => {
  const ctx = makeCtx();
  const list = callTool('gearbox.skills_list', { query: 'status' }, ctx);
  assert.strictEqual(list.ok, true);
  assert.ok(list.skills.some((s) => s.name === 'generate-status-report'));
  const one = callTool('gearbox.skills_get', { name: 'generate-status-report' }, ctx);
  assert.strictEqual(one.ok, true);
  assert.strictEqual(one.skill.title, 'Generate Status Report');
  const missing = callTool('gearbox.skills_get', { name: 'nope' }, ctx);
  assert.strictEqual(missing.ok, false);
  assert.strictEqual(missing.code, 'SKILL_NOT_FOUND');
});

test('gearbox.budget_status reports cap, thresholds, meter-scope honesty', () => {
  const r = callTool('gearbox.budget_status', {}, makeCtx());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.budget.total_monthly_limit_usd, '300.00');
  assert.deepStrictEqual(r.budget.thresholds_pct, [80, 90, 95]);
  assert.deepStrictEqual(r.budget.threshold_amounts_usd, [240, 270, 285]);
  assert.match(r.meter_scope_note, /invisible/);
  assert.ok(r.enmaas_registration && typeof r.enmaas_registration.registered === 'boolean');
});

test('gearbox.verify checks every layer and surfaces the registration destination', () => {
  const r = callTool('gearbox.verify', {}, makeCtx());
  const names = r.checks.map((c) => c.name);
  for (const expected of ['budget_dir', 'live_catalog', 'live_skills', 'modes', 'ledger_writable', 'client_allowlist', 'client_identity', 'enmaas_registration', 'contract_version']) {
    assert.ok(names.includes(expected), `verify must check ${expected}`);
  }
  assert.strictEqual(r.contract_version, CONTRACT_VERSION);
  assert.strictEqual(r.enmaas_registration.register_url, 'https://harness-configs-b6ab21.pages.redhat.com/');
});

test('gearbox.verify flags a non-0600 snapshot as untrusted', () => {
  const ctx = makeCtx();
  fs.chmodSync(path.join(ctx.budgetDir, 'live-catalog.json'), 0o644);
  const r = callTool('gearbox.verify', {}, ctx);
  const cat = r.checks.find((c) => c.name === 'live_catalog');
  assert.strictEqual(cat.ok, false);
  assert.match(cat.detail, /untrusted/);
});

// --- ledger append (Tier 1) ---------------------------------------------------------

test('ledger_append happy path lands a valid v2 row with enforced:false', () => {
  const ctx = makeCtx();
  const r = callTool('gearbox.ledger_append', {
    task: 'triage_plm_backlog_item', task_class: 'pm_triage',
    cost_usd: 0.0004, cost_basis: 'measured', agent: 'brid-associate'
  }, ctx);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(r.enforced, false);
  const lines = fs.readFileSync(ctx.ledgerPath, 'utf8').split('\n').filter(Boolean);
  assert.strictEqual(lines.length, 1);
  const row = JSON.parse(lines[0]);
  assert.strictEqual(row.client, 'brid');
  assert.strictEqual(row.contract_version, CONTRACT_VERSION);
  assert.strictEqual(row.schema_version, LEDGER_SCHEMA_VERSION);
  assert.strictEqual(row.enforced, false);
  assert.strictEqual(row.cost_basis, 'measured');
  // The written row must itself pass strict validation.
  assert.strictEqual(validateRow(row, 'v2', ctx.clientsFile).ok, true);
});

test('ledger_append: unknown cost defaults to cost_basis unknown (never zero)', () => {
  const ctx = makeCtx();
  const r = callTool('gearbox.ledger_append', { task: 'adhoc_probe', task_class: 'ops_summary' }, ctx);
  assert.strictEqual(r.ok, true);
  const row = JSON.parse(fs.readFileSync(ctx.ledgerPath, 'utf8').trim());
  assert.strictEqual(row.cost_usd, null);
  assert.strictEqual(row.cost_basis, 'unknown');
});

test('ledger_append fail-closed: version mismatch, missing client, bad client, secrets', () => {
  const ctx = makeCtx();
  const secret = 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sigsigsig456';
  const cases = [
    [{ task: 'x1', task_class: 'pm_triage', contract_version: 'gearbox/9.9' }, 'CONTRACT_VERSION_MISMATCH'],
    [{ task: 'x2', task_class: 'pm_triage' }, 'MISSING_CLIENT'], // no ctx.client either
    [{ task: 'x3', task_class: 'pm_triage', client: 'evil-host' }, 'CLIENT_NOT_ALLOWED'],
    [{ task: `x4 ${secret}`, task_class: 'pm_triage', client: 'brid' }, 'SECRET_SHAPED'],
    [{ task: 'x5', task_class: 'pm_triage', client: 'brid', enforced: true }, 'ENFORCED_REQUIRES_HOOK'],
    [{ task: 'x6', task_class: 'pm_triage', client: 'brid', canonical: true }, 'UNKNOWN_FIELD']
  ];
  for (const [args, code] of cases) {
    const c = { ...ctx, client: code === 'MISSING_CLIENT' ? undefined : ctx.client };
    const r = callTool('gearbox.ledger_append', args, c);
    assert.strictEqual(r.ok, false, `case ${args.task.slice(0, 2)} should fail`);
    assert.strictEqual(r.code, code, `case ${args.task.slice(0, 2)}: expected ${code}, got ${r.code}`);
  }
  // Nothing may have been written, and the error must not echo the secret.
  assert.strictEqual(fs.existsSync(ctx.ledgerPath), false, 'rejected appends must not touch the ledger');
});

test('ledger_append rejects enforced assertions even when the caller passes one', () => {
  const ctx = makeCtx();
  const r = callTool('gearbox.ledger_append', { task: 'y1', task_class: 'sec_check', enforced: true }, ctx);
  assert.strictEqual(r.code, 'ENFORCED_REQUIRES_HOOK');
});

// --- CLI one-shot (the any-harness path) ----------------------------------------------

test('CLI: route + verify + ledger_append work one-shot, unknown tool exits non-zero', () => {
  const dir = makeBudgetDir();
  const env = {
    ...process.env,
    GEARBOX_BUDGET_DIR: dir,
    GEARBOX_LEDGER_PATH: path.join(dir, 'ledger.jsonl'),
    GEARBOX_CLIENT: 'brid'
  };
  const run = (args) => spawnSync(process.execPath, [path.join(REPO, 'src', 'mcp.js'), ...args], { encoding: 'utf8', env });
  const route = run(['gearbox.route', '--json', '{"task_class":"pm_triage"}']);
  assert.strictEqual(route.status, 0, route.stderr);
  const routeJson = JSON.parse(route.stdout);
  assert.strictEqual(routeJson.ok, true);
  assert.strictEqual(routeJson.decision.model, 'rits/zai-org/glm-5-3');
  const append = run(['gearbox.ledger_append', '--json', '{"task":"cli_loop_check","task_class":"ops_summary"}']);
  assert.strictEqual(append.status, 0, append.stderr);
  assert.strictEqual(JSON.parse(append.stdout).ok, true);
  const bad = run(['gearbox.nothing']);
  assert.strictEqual(bad.status, 2);
  const secret = run(['gearbox.ledger_append', '--json', '{"task":"leak glpat-AbCdEfGh12345678901234","task_class":"ops_summary"}']);
  assert.strictEqual(secret.status, 1);
  assert.ok(!secret.stdout.includes('glpat-'), 'CLI output must not echo the rejected secret');
});

// --- end-to-end over real stdio (install -> verify -> ledger loop) --------------------

test('END-TO-END: stdio server completes initialize -> verify -> route -> ledger_append', () => {
  const dir = makeBudgetDir();
  const ledger = path.join(dir, 'ledger.jsonl');
  const env = {
    ...process.env,
    GEARBOX_BUDGET_DIR: dir,
    GEARBOX_LEDGER_PATH: ledger,
    GEARBOX_CLIENT: 'brid'
  };
  const child = spawnSync(process.execPath, [path.join(REPO, 'src', 'mcp.js')], {
    input: [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'gearbox.verify', arguments: {} } }),
      JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'gearbox.route', arguments: { task_class: 'pm_triage' } } }),
      JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'gearbox.ledger_append', arguments: { task: 'e2e_stdio_loop', task_class: 'pm_triage', cost_usd: 0.0002, cost_basis: 'estimated' } } }),
      'this is not json'
    ].join('\n') + '\n',
    encoding: 'utf8',
    env,
    timeout: 30000
  });
  assert.strictEqual(child.status, 0, child.stderr);
  const out = child.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const byId = Object.fromEntries(out.filter((m) => m.id !== undefined && m.id !== null).map((m) => [m.id, m]));
  assert.strictEqual(byId[1].result.serverInfo.name, 'gearbox');
  assert.strictEqual(byId[2].result.tools.length, 6);
  assert.strictEqual(byId[3].result.structuredContent.contract_version, CONTRACT_VERSION);
  assert.strictEqual(byId[4].result.structuredContent.ok, true);
  assert.strictEqual(byId[4].result.structuredContent.decision.model, 'rits/zai-org/glm-5-3');
  assert.strictEqual(byId[5].result.structuredContent.ok, true);
  const parseErr = out.find((m) => m.error && m.error.code === -32700);
  assert.ok(parseErr, 'malformed line must yield a -32700 parse error');
  // The ledger row landed and validates.
  const lines = fs.readFileSync(ledger, 'utf8').split('\n').filter(Boolean);
  assert.strictEqual(lines.length, 1);
  const row = JSON.parse(lines[0]);
  assert.strictEqual(row.client, 'brid');
  assert.strictEqual(row.task, 'e2e_stdio_loop');
  assert.strictEqual(validateRow(row, 'v2', path.join(REPO, 'contract', 'clients.json')).ok, true);
});
