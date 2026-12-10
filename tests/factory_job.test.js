'use strict';
/**
 * Machine-gate R4-run version-robustness (t_3b07a964).
 *
 * The old gate ran the worker's suite as `node --test tests/` (bare directory).
 * Live probes on this machine (2026-12-10, see the task card): that positional is
 * resolved as a MODULE path on node v22.22.3, v26.0.0, and v26.7.0 —
 * `Error: Cannot find module '<work>/tests'` → exit 1 — a false-FAIL regardless of
 * test quality. Only v26.12.1 scans the directory. Worse, the literal-glob fallback
 * (`--test 'tests/*.test.js'`) exits 0 on every build when ZERO files match
 * (empty tests/ or missing tests/) — a false-PASS for a worker that shipped no tests.
 *
 * The robust form pinned here: the factory's own node build (process.execPath —
 * never a PATH lottery) running EXPLICIT test-file paths, failing closed when
 * the enumeration is empty. Explicit file paths are the only `node --test`
 * positional form supported on every node ≥ 18.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { JOBS, JOB_SELF, workerSuiteCommand } = require('../src/factory_job.js');

// A genuinely green, spec-compliant worker suite (full R5 shape + node:test).
const GREEN_MODULE = 'module.exports = { summarizeLedger(rows) { let c = 0; let u = 0; '
  + 'for (const r of rows) { if (typeof r.cost_usd === "number") c += r.cost_usd; else u += 1; } '
  + 'return { rows_total: rows.length, cost_total_usd: Math.round(c * 1e6) / 1e6, rows_unknown_cost: u }; } };\n';
const GREEN_SUITE = "const { test } = require('node:test');\n"
  + "const assert = require('node:assert');\n"
  + "const m = require('../src/ledger_stats.js');\n"
  + "test('empty rows', () => { const r = m.summarizeLedger([]); assert.strictEqual(r.rows_total, 0); });\n"
  + "test('all numeric costs', () => { const r = m.summarizeLedger([{cost_usd: 0.1}, {cost_usd: 0.2}]); assert.strictEqual(r.cost_total_usd, 0.3); });\n"
  + "test('mixed rows with null / missing costs', () => { const r = m.summarizeLedger([{cost_usd: 0.5}, {cost_usd: null}, {}]); assert.strictEqual(r.rows_unknown_cost, 2); });\n";

function makeJobDir(opts) {
  const o = opts || {};
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-r4run-'));
  for (const d of ['work/src', 'work/tests', 'logs']) fs.mkdirSync(path.join(jobDir, d), { recursive: true });
  if (!o.skipModule) fs.writeFileSync(path.join(jobDir, 'work', 'src', 'ledger_stats.js'), GREEN_MODULE);
  if (!o.skipTests) fs.writeFileSync(path.join(jobDir, 'work', 'tests', 'ledger_stats.test.js'), GREEN_SUITE);
  return jobDir;
}

const makeRunner = (jobDir) => {
  const seen = [];
  return {
    seen,
    runner: {
      jobDir,
      workDir: path.join(jobDir, 'work'),
      exists: (p) => fs.existsSync(p),
      readFile: (p) => fs.readFileSync(p, 'utf8'),
      writeFile: (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); },
      runText: async (cmd, cwd, env) => {
        seen.push({ cmd, env });
        // Mirrors src/factory.js spawnEnv: merge over process.env, undefined removes.
        const childEnv = { ...process.env };
        for (const k of Object.keys(env || {})) {
          if (env[k] === undefined) delete childEnv[k];
          else childEnv[k] = env[k];
        }
        const out = spawnSync(cmd[0], cmd.slice(1), { cwd, encoding: 'utf8', env: childEnv });
        return { status: out.status, output: out.stdout + (out.stderr || '') };
      },
    },
  };
};

// Scrub env mirror for direct (non-machineChecks) probe spawns below.
function scrubbedEnv() {
  const e = { ...process.env };
  delete e.NODE_TEST_CONTEXT;
  return e;
}

test('workerSuiteCommand pins the factory node build and enumerates explicit test files — never a bare directory', () => {
  const jobDir = makeJobDir();
  const work = path.join(jobDir, 'work');
  const cmd = workerSuiteCommand(work);

  assert.strictEqual(cmd.node, process.execPath, 'gate must run the factory\'s own node build (process.execPath), not PATH node');
  assert.deepStrictEqual(cmd.args, ['--test', path.join('tests', 'ledger_stats.test.js')], 'arguments are --test plus explicit file paths');
  for (const a of cmd.args.slice(1)) {
    const abs = path.join(work, a);
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).isFile(), `target must be an existing FILE, not a directory: ${a}`);
    assert.match(a, /\.test\.[cm]?js$/, `targets are enumerated test files: ${a}`);
  }

  // Every .test.[cm]js file is picked up, sorted for determinism.
  fs.writeFileSync(path.join(work, 'tests', 'extra.test.mjs'), "import('node:test').then((t) => t.test('ok', () => {}));\n");
  const cmd2 = workerSuiteCommand(work);
  assert.deepStrictEqual(cmd2.args, ['--test', path.join('tests', 'extra.test.mjs'), path.join('tests', 'ledger_stats.test.js')]);

  // No ensemble → empty enumeration (length 1: just --test); the caller must fail closed.
  const noTests = makeJobDir({ skipTests: true });
  assert.strictEqual(workerSuiteCommand(path.join(noTests, 'work')).args.length, 1, 'no test files → empty form, never node\'s zero-match semantics');
});

test('machine gate R4-run is true for a genuinely green suite — every gate spawn runs the factory\'s own node build', async () => {
  const jobDir = makeJobDir();
  const { seen, runner } = makeRunner(jobDir);
  const res = await JOBS[JOB_SELF].machineChecks(runner);

  const r4 = res.find((c) => c.id === 'R4-run');
  assert.ok(r4, 'R4-run check exists');
  assert.ok(r4.ok, `R4-run must be TRUE on a genuinely green suite, whatever node sits first on PATH :: ${r4.detail}`);
  assert.match(r4.detail, /exit 0/, `detail reports the green run :: ${r4.detail}`);

  for (const s of seen) {
    assert.strictEqual(s.cmd[0], process.execPath, `every machine-gate spawn must use process.execPath, got: ${s.cmd[0]}`);
  }
  const suite = seen.find((s) => s.cmd.includes('--test'));
  assert.ok(suite, 'the suite command was spawned');
  assert.strictEqual(suite.env && suite.env.NODE_TEST_CONTEXT, undefined,
    'the gate scrubs inherited NODE_TEST_CONTEXT (inherited, node:test skips running files and exits 0 on EVERY build — a vacuous pass)');
  assert.ok(!suite.cmd.some((a) => {
    const p = path.join(runner.workDir, a);
    return fs.existsSync(p) && fs.statSync(p).isDirectory();
  }), 'no bare-directory positional — that form MODULE_NOT_FOUNDs on node v22.22.3/v26.0.0/v26.7.0');
});

test('R4-run fails CLOSED when the worker shipped no test files (explicit fail-closed, not node zero-match semantics)', async () => {
  const jobDir = makeJobDir({ skipTests: true });
  const { runner } = makeRunner(jobDir);
  const res = await JOBS[JOB_SELF].machineChecks(runner);
  const r4 = res.find((c) => c.id === 'R4-run');
  assert.ok(!r4.ok, 'no test files → R4-run must be false');
  assert.match(String(r4.detail), /no .*test/i, `fail-closed detail must say so, so it is distinguishable from a run failure :: ${r4.detail}`);
});

test('R4-run catches a genuinely failing suite — the gate really executes the tests (recursion-skip vacuous pass is scrubbed away)', async () => {
  const jobDir = makeJobDir({ skipTests: true });
  fs.writeFileSync(path.join(jobDir, 'work', 'tests', 'ledger_stats.test.js'),
    "const { test } = require('node:test');\n"
    + "const assert = require('node:assert');\n"
    + "const m = require('../src/ledger_stats.js');\n"
    + "test('deliberately failing', () => { assert.strictEqual(m.summarizeLedger([{cost_usd: 1}]).rows_total, 99); });\n");
  const { runner } = makeRunner(jobDir);
  // This test itself runs under node:test: prove the gate child escapes the
  // inherited NODE_TEST_CONTEXT and actually RUNS the suite (pre-fix, an
  // inherited context made node exit 0 here even for red suites — probed on
  // v22.22.3, v26.0.0, v26.7.0 and v26.12.1).
  const res = await JOBS[JOB_SELF].machineChecks(runner);
  const r4 = res.find((c) => c.id === 'R4-run');
  assert.ok(!r4.ok, 'a suite with a failing test must fail R4-run');
  assert.match(String(r4.detail), /exit 1/, `detail shows the real red run, not a skip :: ${r4.detail}`);
});

test('briefs no longer instruct workers to use the version-fragile bare-dir form', () => {
  const ctx = { jobId: 'factory_selfcheck', id: 'gbt_x', jobDir: '/tmp/x', iter: 1, findings: [], ledgerStepTaskId: 't', stepLabel: 's' };
  const wb = JOBS[JOB_SELF].workerBrief(ctx);
  const rb = JOBS[JOB_SELF].revisionBrief(ctx);
  for (const b of [wb, rb]) {
    assert.ok(!b.includes('`node --test tests/`'), 'the fragile bare-dir form is gone from briefs');
    assert.ok(b.includes('node --test tests/ledger_stats.test.js'), 'workers get the explicit-file form (green on every node build)');
  }
});

// Opt-in cross-build acceptance: GEARBOX_TEST_PROBE_NODES=a:b:c (see t_3b07a964).
// Runs the gate's actual command form under every listed node build, green AND
// red discrimination, with the test-runner context scrubbed.
test('the gate\'s explicit-file --test form discriminates green/red under every probed build (GEARBOX_TEST_PROBE_NODES)', async (t) => {
  const list = (process.env.GEARBOX_TEST_PROBE_NODES || '').split(':').filter(Boolean);
  if (list.length === 0) return t.skip('set GEARBOX_TEST_PROBE_NODES=/path/node:/path/node to sweep builds');
  const env = scrubbedEnv();
  const job = makeJobDir();
  const cmd = workerSuiteCommand(path.join(job, 'work'));

  const red = makeJobDir({ skipTests: true });
  fs.writeFileSync(path.join(red, 'work', 'tests', 'ledger_stats.test.js'),
    "const { test } = require('node:test');\nconst assert = require('node:assert');\ntest('deliberately failing', () => { assert.strictEqual(1, 2); });\n");

  for (const bin of list) {
    const g = spawnSync(bin, cmd.args, { cwd: path.join(job, 'work'), encoding: 'utf8', timeout: 60000, env });
    assert.strictEqual(g.status, 0, `${bin}: the gate's explicit-file form must run the green suite green (took exit ${g.status})`);
    const r = spawnSync(bin, workerSuiteCommand(path.join(red, 'work')).args, { cwd: path.join(red, 'work'), encoding: 'utf8', timeout: 60000, env });
    assert.strictEqual(r.status, 1, `${bin}: the gate's explicit-file form must CATCH a red suite (took exit ${r.status})`);
  }
});
