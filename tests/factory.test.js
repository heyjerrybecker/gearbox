'use strict';
/**
 * Gearbox factory tests (P1–P3, t_a763373c) — node --test, zero dependencies.
 *
 * Everything here is hermetic: temp budget dirs, temp traces roots, stub
 * artifacts, no LLM calls, no host installs. The full-loop test drives the
 * chatgpt-desktop adapter (whose runSession honestly refuses GUI automation),
 * exercising verify → budget → wire → worker/fail → review/fail-closed →
 * escalate plus every hook-written ledger row against the real contract.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const {
  runTrace, budgetGuard, hookRow, appendRows, parseVerdict, estimateCost,
} = require('../src/factory.js');
const { JOBS, JOB_SELF } = require('../src/factory_job.js');
const { CONTRACT_VERSION } = require('../src/contract.js');
const registry = require('../src/adapters/registry.js');

function makeBudgetDir(overrides) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-factory-'));
  const catalog = {
    degraded: false,
    models: {
      'rits/zai-org/glm-5-3': { id: 'rits/zai-org/glm-5-3', provider: 'enmaas-chat', routing_tier: 'planners', price_usd_per_mtok: { in: 1.2, out: 4.0 } },
    },
  };
  const skills = { generated_at: '2026-12-09T00:00:00Z', skills: [{ name: 'extract-decision-options', title: 'Extract Decision Options', tags: ['skill', 'plm'] }] };
  const modes = { model_loe_matrix: { matrix: { pm_triage: { winner: 'GLM-5-3:low ($0.0004, 3s)', alternates: [] } } } };
  const baseline = {
    total_monthly_limit_usd: '300.00',
    workforce_monthly_limit_usd: '300.00',
    total_spent_usd: '0.00',
    offer_threshold_percent: [80, 90, 95],
    verification: 'user_reported',
    current_report_classification: { level: 'normal', remaining_total_usd: '300.00' },
    ...(overrides && overrides.baseline ? overrides.baseline : {}),
  };
  const files = { 'live-catalog.json': catalog, 'live-skills.json': skills, 'modes.json': modes, 'baseline.json': baseline };
  for (const [name, obj] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
    fs.chmodSync(path.join(dir, name), 0o600);
  }
  return dir;
}

function makeCtx(budgetDir) {
  return {
    budgetDir: budgetDir || makeBudgetDir(),
    ledgerPath: undefined, // filled per-test
    clientsFile: path.join(REPO, 'contract', 'clients.json'),
    client: 'goose',
  };
}

// --- budget guard -------------------------------------------------------------

test('budgetGuard blocks on unregistered / over-cap / trace cap / no baseline, with codes', () => {
  const base = { enmaas_registration: { registered: true, register_url: 'x' }, budget: { total_monthly_limit_usd: '300.00', total_spent_usd: String(10) }, ledger_enmaas_routed_mtd_usd: 0.5 };
  assert.ok(budgetGuard(base, 0, 0.5).ok);
  const codes = (r) => r.reasons.map((x) => x.code).sort();

  const unreg = budgetGuard({ ...base, enmaas_registration: { registered: false, register_url: 'x' } }, 0, 0.5);
  assert.ok(!unreg.ok); assert.deepStrictEqual(codes(unreg), ['NOT_REGISTERED']);

  const monthly = budgetGuard(base, 0, 0.5);
  // 10 reported + ledger 0.5 under 300 → fine; push over:
  const over = budgetGuard({ ...base, ledger_enmaas_routed_mtd_usd: 300.5 }, 0, 0.5);
  assert.ok(!over.ok); assert.ok(codes(over).includes('MONTHLY_CAP'));

  const trace = budgetGuard(base, 0.5, 0.5);
  assert.ok(!trace.ok); assert.deepStrictEqual(codes(trace), ['TRACE_CAP']);

  const nobase = budgetGuard({ enmaas_registration: { registered: true } }, 0, 0.5);
  assert.ok(!nobase.ok); assert.deepStrictEqual(codes(nobase), ['NO_BASELINE']);
});

// --- hook rows (v2-hook writer) ------------------------------------------------

test('hookRow writes enforced:true rows that validate, and scrubs secret-shaped labels without dropping the record', () => {
  const budgetDir = makeBudgetDir();
  const ctx = { budgetDir, ledgerPath: path.join(budgetDir, 'ledger.jsonl'), clientsFile: path.join(REPO, 'contract', 'clients.json'), client: 'goose' };
  const clean = hookRow({ taskId: 'gbt_test_1', taskClass: 'ops_summary', label: 'goose factory trace: implement (iter 1)', client: 'goose', agent: 'factory:worker', cost: { cost_usd: 0.012, basis: 'estimated' } }, ctx);
  assert.strictEqual(clean.contract_reject, null);
  assert.strictEqual(clean.row.enforced, true);
  assert.strictEqual(clean.row.client, 'goose');
  assert.strictEqual(clean.row.cost_basis, 'estimated');

  const dirty = hookRow({ taskId: 'gbt_test_2', taskClass: 'ops_summary', label: 'task with sk-proj-abc123SECRET inside', client: 'goose' }, ctx);
  assert.match(dirty.row.task, /^\[scrubbed:/);

  const r = appendRows([clean, dirty], ctx);
  assert.ok(r.ok);
  const lines = fs.readFileSync(ctx.ledgerPath, 'utf8').trim().split('\n');
  assert.strictEqual(lines.length, 2);
  const rows = lines.map((l) => JSON.parse(l));
  assert.strictEqual(rows[0].enforced, true);
  assert.match(rows[1].task, /^\[scrubbed:/);
  assert.ok((fs.statSync(ctx.ledgerPath).mode & 0o777) === 0o600, 'new ledger created 0600');
});

// --- review verdict parsing (fail-closed) -------------------------------------

test('parseVerdict reads the verdict file; unparseable reviews fail CLOSED to REVISE with a finding', async () => {
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-verdict-'));
  fs.mkdirSync(path.join(jobDir, 'review'), { recursive: true });
  fs.writeFileSync(path.join(jobDir, 'review', 'verdict_1.json'), JSON.stringify({ verdict: 'PASS', findings: [], checks: { R1: true, R5: false } }));
  const good = parseVerdict(jobDir, 1, '');
  assert.strictEqual(good.verdict, 'PASS');
  assert.strictEqual(good.parse_ok, true);

  const empty = parseVerdict(jobDir, 2, 'I think it looks fine, no worries.');
  assert.strictEqual(empty.verdict, 'REVISE');
  assert.strictEqual(empty.parse_ok, false);
  assert.ok(empty.findings.length >= 1);
  assert.match(empty.findings[0].evidence, /unparseable/i);
});

// --- cost estimates -------------------------------------------------------------

test('estimateCost applies GLM list prices with cache-read separation (unknown models flagged)', () => {
  const glm = estimateCost('rits/zai-org/glm-5-3', { input_tokens: 1200000, cached_input_tokens: 1000000, output_tokens: 1000 });
  // 200K uncached*1.2 + 1M cached*0.12 + 1K out*4.0 → 0.24 + 0.12 + 0.004 = 0.364
  assert.strictEqual(glm.cost_usd, 0.364);
  assert.strictEqual(glm.basis, 'estimated');

  const unknown = estimateCost('mystery-model', { input_tokens: 1000000, output_tokens: 0 });
  assert.ok(unknown.source.includes('default/GLM assumption'), 'unknown model prices are flagged, never silent');
  assert.strictEqual(estimateCost('rits/zai-org/glm-5-3', null), null);
});

// --- machine gate discrimination -------------------------------------------------

test('machine gate distinguishes a compliant module from one missing the unknown≠zero invariant (R5)', async () => {
  const job = JOBS[JOB_SELF];
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-machine-'));
  fs.mkdirSync(path.join(jobDir, 'work', 'src'), { recursive: true });
  fs.mkdirSync(path.join(jobDir, 'work', 'tests'), { recursive: true });
  fs.mkdirSync(path.join(jobDir, 'logs'), { recursive: true });

  // Phase 1: worker-compliant-but-incomplete module (the seeded gap).
  fs.writeFileSync(path.join(jobDir, 'work', 'src', 'ledger_stats.js'),
    'module.exports = { summarizeLedger(rows) { let c = 0; for (const r of rows) { if (typeof r.cost_usd === "number") c += r.cost_usd; } return { rows_total: rows.length, cost_total_usd: Math.round(c * 1e6) / 1e6 }; } };\n');
  fs.writeFileSync(path.join(jobDir, 'work', 'tests', 'ledger_stats.test.js'),
    "const { test } = require('node:test');\nconst m = require('../src/ledger_stats.js');\ntest('empty', () => { const r = m.summarizeLedger([]); });\ntest('mixed with null', () => { const r = m.summarizeLedger([{cost_usd: 1}, {cost_usd: null}]); });\n");

  const runner = {
    jobDir, workDir: path.join(jobDir, 'work'),
    exists: (p) => fs.existsSync(p),
    readFile: (p) => fs.readFileSync(p, 'utf8'),
    writeFile: (p, t) => fs.writeFileSync(p, t),
    runText: async (cmd, cwd, env) => {
      // Mirrors src/factory.js spawnEnv (t_3b07a964): undefined removes the key.
      // Without this, a gate spawn running under an outer `node --test` inherits
      // NODE_TEST_CONTEXT, node:test skips running files and exits 0 — the
      // R4-run assertions below would pass vacuously on every node build.
      const childEnv = { ...process.env };
      for (const k of Object.keys(env || {})) {
        if (env[k] === undefined) delete childEnv[k];
        else childEnv[k] = env[k];
      }
      const out = require('node:child_process').spawnSync(cmd[0], cmd.slice(1), { cwd, encoding: 'utf8', env: childEnv });
      return { status: out.status, output: out.stdout + (out.stderr || '') };
    },
  };
  const phase1 = await job.machineChecks(runner);
  const by = (id) => phase1.find((c) => c.id === id);
  assert.ok(by('R1').ok, 'exports summarizeLedger');
  assert.strictEqual(by('R2').ok, false, 'shape lacks rows_unknown_cost');
  assert.ok(by('R4').ok, 'static test coverage');
  assert.strictEqual(by('R5').ok, false, 'unknown≠zero NOT honored → R5 must fail');
  assert.strictEqual(by('R4-run').ok, true, 'worker suite green even though incomplete — exactly the gap the reviewer must catch');

  // Phase 2: amended module — the gate must now pass everything.
  fs.writeFileSync(path.join(jobDir, 'work', 'src', 'ledger_stats.js'),
    'module.exports = { summarizeLedger(rows) { let c = 0; let u = 0; for (const r of rows) { if (typeof r.cost_usd === "number") c += r.cost_usd; else u += 1; } return { rows_total: rows.length, cost_total_usd: Math.round(c * 1e6) / 1e6, rows_unknown_cost: u }; } };\n');
  const phase2 = await job.machineChecks(runner);
  for (const c of phase2) assert.ok(c.ok, `${c.id} should pass after the revision: ${c.detail}`);
});

// --- adapters: wiring files are generated, secret-free, client-stamped ---------

test('adapters generate per-trace wiring without secrets on disk (pi auth uses !printenv, codex toml keychain-sourced)', () => {
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-wiring-'));
  for (const d of ['work', 'wiring', 'review', 'logs']) fs.mkdirSync(path.join(jobDir, d), { recursive: true });
  const ctx = { budgetDir: makeBudgetDir(), ledgerPath: '/tmp/gb-test-ledger.jsonl', clientsFile: path.join(REPO, 'contract', 'clients.json'), client: 'pi' };

  // pi: key sourcing command, never a literal.
  const pi = registry.get('pi');
  const piPrep = pi.prepare({ jobDir, ctx, repoRoot: REPO });
  assert.ok(piPrep.ok);
  const authText = fs.readFileSync(path.join(piPrep.agent_dir, 'auth.json'), 'utf8');
  assert.match(authText, /!printenv ENMAAS_API_KEY/);
  assert.ok(!/sk-[A-Za-z0-9]{8}/.test(authText), 'no key literals on disk');

  // codex: keychain auth command; gearbox mcp with client env; no key literals.
  const codex = registry.get('codex');
  const codexPrep = codex.prepare({ jobDir, ctx, repoRoot: REPO });
  assert.ok(codexPrep.ok);
  const toml = fs.readFileSync(path.join(codexPrep.codex_home, 'config.toml'), 'utf8');
  assert.match(toml, /find-generic-password/);
  assert.match(toml, /GEARBOX_CLIENT = "codex"/);
  assert.ok(!/sk-[A-Za-z0-9]{8}/.test(toml) && !/Bearer [A-Za-z0-9]/.test(toml));

  // claude: --settings hook file + mcp.json with client env.
  const claude = registry.get('claude-code');
  const cPrep = claude.prepare({ jobDir, ctx, repoRoot: REPO });
  assert.ok(cPrep.ok);
  const mcp = JSON.parse(fs.readFileSync(cPrep.files[0], 'utf8'));
  assert.strictEqual(mcp.mcpServers.gearbox.env.GEARBOX_CLIENT, 'claude-code');
  assert.match(fs.readFileSync(cPrep.settings_file, 'utf8'), /PostToolUse/);

  // opencode: gearbox mcp block with client env.
  const oc = registry.get('opencode');
  const ocPrep = oc.prepare({ jobDir, ctx, repoRoot: REPO });
  assert.ok(ocPrep.ok);
  const occ = JSON.parse(fs.readFileSync(ocPrep.files[0], 'utf8'));
  assert.strictEqual(occ.mcp.gearbox.environment.GEARBOX_CLIENT, 'opencode');

  // goose: honest availability detail includes the provider file state.
  const goose = registry.get('goose');
  assert.ok(goose.availability().installed === false || goose.availability().installed === true);
  assert.ok(goose.availability().detail.length > 0);
});

// --- opencode: deny-first permission pinning (t_896eb435, mirrors claude-code allowlist) ---

test('opencode wiring pins permissions deny-first (catch-all deny, job-dir fences, zai/gearbox-only policies, no --auto)', () => {
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-oc-perm-'));
  for (const d of ['work', 'wiring', 'review', 'logs']) fs.mkdirSync(path.join(jobDir, d), { recursive: true });
  const ctx = { budgetDir: makeBudgetDir(), ledgerPath: '/tmp/gb-test-oc-ledger.jsonl', clientsFile: path.join(REPO, 'contract', 'clients.json'), client: 'opencode' };

  const oc = registry.get('opencode');
  const prep = oc.prepare({ jobDir, ctx, repoRoot: REPO });
  assert.ok(prep.ok);
  assert.ok(fs.readFileSync(prep.files[0], 'utf8').includes('"permissions"'));
  const cfg = JSON.parse(fs.readFileSync(prep.files[0], 'utf8'));
  assert.ok(Array.isArray(cfg.permissions), 'permissions list generated');
  assert.ok(Array.isArray(cfg.policies), 'policies list generated');

  // (1) allowlist floor: a catch-all deny is the FIRST rule — anything not re-allowed is denied
  //     (OpenCode v2 is last-match-wins with an allow-all base policy, so the deny must lead).
  assert.deepStrictEqual(cfg.permissions[0], { action: '*', resource: '*', effect: 'deny' });
  const has = (a, r, e) => cfg.permissions.some((p) => p.action === a && p.resource === r && p.effect === e);
  const idx = (a, r, e) => cfg.permissions.findIndex((p) => p.action === a && p.resource === r && p.effect === e);

  // (2) named hard classes denied at the permission layer (policies re-enforce below)
  for (const a of ['shell', 'webfetch', 'websearch', 'execute', 'subagent', 'skill', 'question', 'generate_image', 'external_directory']) {
    assert.ok(has(a, '*', 'deny'), `permission deny ${a}:*`);
  }

  // (3) file surface fenced to THIS trace's job dir: escape shapes denied, job-dir absolutes re-allowed
  for (const a of ['read', 'edit']) {
    assert.ok(has(a, '/*', 'deny'), `${a}: absolute (external) targets denied`);
    assert.ok(has(a, '..*', 'deny'), `${a}: leading ../ escapes denied`);
    assert.ok(has(a, '*../*', 'deny'), `${a}: interior ../ escapes denied`);
    assert.ok(has(a, `${jobDir}/*`, 'allow'), `${a}: this trace's job dir is the only absolute allow`);
    assert.ok(idx(a, '/*', 'deny') < idx(a, `${jobDir}/*`, 'allow'), `${a}: in-trace allow must come after the absolute fence (last-match-wins)`);
    for (const p of cfg.permissions.filter((x) => x.action === a && x.effect === 'allow')) {
      assert.ok(p.resource === '*' || p.resource === `${jobDir}/*`, `${a} allows must be the fenced pair, not "${p.resource}"`);
    }
  }

  // (4) MCP tool allowlist: exactly the four gearbox tools (dots normalize to _ in v2 action names)
  const mcpAllows = cfg.permissions.filter((p) => p.effect === 'allow' && p.action !== 'read' && p.action !== 'edit' && p.action !== 'glob' && p.action !== 'grep');
  assert.deepStrictEqual(mcpAllows.map((p) => p.action).sort(),
    ['gearbox_gearbox_budget_status', 'gearbox_gearbox_ledger_append', 'gearbox_gearbox_route', 'gearbox_gearbox_verify']);
  // glob/grep allowed (claude-code parity: Glob/Grep) — their resources are patterns, scoping documented in hosts card.
  assert.ok(has('glob', '*', 'allow') && has('grep', '*', 'allow'));

  // (5) policies harden past --auto/saved approvals: zai provider, gearbox MCP, tool hard-denies
  const px = (a, r, e) => cfg.policies.some((p) => p.action === a && p.resource === r && p.effect === e);
  const pidx = (a, r) => cfg.policies.findIndex((p) => p.action === a && p.resource === r);
  assert.ok(px('provider.use', '*', 'deny') && px('provider.use', 'zai', 'allow'), 'zai (EnMaaS) is the only usable provider');
  assert.ok(px('mcp.use', '*', 'deny') && px('mcp.use', 'gearbox', 'allow'), 'gearbox is the only usable MCP server');
  assert.ok(pidx('provider.use', '*') < pidx('provider.use', 'zai'), 'provider allow must come after the wildcard deny');
  assert.ok(pidx('mcp.use', '*') < pidx('mcp.use', 'gearbox'), 'mcp allow must come after the wildcard deny');
  assert.ok(px('skill.use', '*', 'deny') && px('plugin.use', '*', 'deny') && px('websearch.use', '*', 'deny'));
  for (const t of ['shell:*', 'webfetch:*', 'websearch:*', 'execute:*', 'subagent:*', 'question:*', 'external_directory:*']) {
    assert.ok(px('tool.use', t, 'deny'), `policy hard-deny ${t}`);
  }

  // (6) --auto is gone: the pinned config is the boundary, not an approval flag
  const args = oc.sessionArgs();
  assert.ok(!args.includes('--auto'), 'no --auto flag anywhere in session args');
  assert.ok(args.includes('--standalone') && args.includes('json'));

  // (7) still secret-free on disk
  const raw = fs.readFileSync(prep.files[0], 'utf8');
  assert.ok(!/sk-[A-Za-z0-9]{8}/.test(raw), 'no key literals in the generated config');
});

// --- full loop, hermetic: a GUI harness refuses honestly and the conveyor escalates ---

test('runTrace(chatgpt-desktop) is hermetic: verify→budget→wire→fail-closed loop→ESCALATE, hook rows on the shared ledger', async () => {
  const budgetDir = makeBudgetDir();
  const ledgerPath = path.join(budgetDir, 'ledger.jsonl');
  const tracesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-traces-'));
  const r = await runTrace({
    harness: 'chatgpt-desktop',
    ctxOptions: { budgetDir, ledgerPath },
    tracesRoot,
    maxReviews: 2,
    maxSpendUsd: 0.5,
  });
  assert.strictEqual(r.verdict, 'ESCALATE');
  assert.strictEqual(r.trace.steps[0].status, 'ok', 'verify passed (registration comes from the live keychain)');
  const kinds = r.trace.steps.map((s) => `${s.kind}:${s.status}`);
  assert.ok(kinds.includes('budget:ok'));
  assert.ok(kinds.includes('wire:ok'), 'chatgpt prepare writes the human checklist');
  assert.ok(kinds.filter((k) => k.startsWith('worker:FAILED')).length === 2, 'both worker sessions refused honestly (GUI harness)');
  assert.ok(r.trace.steps.some((s) => s.kind === 'review' && s.verdict === 'REVISE'), 'reviews failed CLOSED (no verdict file possible from a GUI)');
  assert.ok(r.trace.ledger_proofs.filter((x) => x.enforced === true).length >= 4, 'hook rows for every session landed');
  assert.strictEqual(r.trace.acceptance.pass, false, 'acceptance honestly fails — no model-written rows possible from this harness');
  assert.match(fs.readFileSync(path.join(r.jobDir, 'wiring', 'HUMAN_CHECKLIST.md'), 'utf8'), /Codex/);

  // trace artifacts written
  const tj = JSON.parse(fs.readFileSync(path.join(r.jobDir, 'trace.json'), 'utf8'));
  assert.strictEqual(tj.contract_version, CONTRACT_VERSION);
  assert.match(fs.readFileSync(path.join(r.jobDir, 'trace.md'), 'utf8'), /Honest boundaries/);
});

// --- refusal: an unknown harness produces an honest error, no trace dir -------

test('runTrace refuses unknown harnesses up front (a refusal is not a trace)', async () => {
  const tracesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-traces-'));
  const before = fs.readdirSync(tracesRoot).length;
  const bad = await runTrace({ harness: 'nonexistent', tracesRoot });
  assert.strictEqual(bad.ok, false);
  assert.ok(/unknown harness/.test(bad.error));
  assert.strictEqual(fs.readdirSync(tracesRoot).length, before, 'no trace dir created for a refusal');
});

// --- the seeded gap is stated, never hidden --------------------------------------

test('the selfcheck job states its seeded compliance gap in every trace', () => {
  assert.match(JOBS[JOB_SELF].seeded_gap_note, /R5/);
  assert.match(JOBS[JOB_SELF].seeded_gap_note, /never hidden/);
  assert.strictEqual(JOBS[JOB_SELF].checklist.length, 5);
});
