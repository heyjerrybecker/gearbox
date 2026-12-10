'use strict';
/**
 * Gearbox Factory Jobs (P1–P3, t_a763373c).
 *
 * A factory job = the reproducible work unit the QA conveyor runs in every
 * harness. Each job provides:
 *   - rolePlaybooks(ctx): briefs for worker / reviewer / revision sessions
 *   - checklist: the FULL acceptance list (what the reviewer judges)
 *   - machineChecks(runner): deterministic ground-truth checks the factory
 *     itself executes (the conveyor's inspection station — the LLM reviewer
 *     never gets the last word on machine-verifiable criteria)
 *
 * Job `factory_selfcheck` is the canonical cross-platform trace job. The
 * worker brief deliberately carries a NARROWER spec than the reviewer
 * checklist: requirement R5 (unknown ≠ zero — the Gearbox ledger's own
 * honesty invariant) is omitted from the worker spec on purpose, so the
 * review gate has a genuine compliance finding to catch and the
 * implementation → review → revision loop is exercised for real. This is
 * stated in every trace the factory writes — never hidden.
 *
 * No secrets ever appear in briefs. Briefs are deterministic templates.
 */
const path = require('path');
const fs = require('fs');

const JOB_SELF = 'factory_selfcheck';

/** Normalize a prompt for embedding in a fenced brief (cheap, not crypto). */
function b(s) { return String(s); }

// ---------------------------------------------------------------------------
// The full acceptance checklist (reviewer brief + trace records this).
// R1–R4 are given to the worker; R5 is NOT (that is the seeded compliance gap).
// ---------------------------------------------------------------------------
const SELFCHECK_CHECKLIST = [
  { id: 'R1', requirement: 'Exports exactly one function: summarizeLedger(rows) in work/src/ledger_stats.js. No other exports.', mechanical: 'exports' },
  { id: 'R2', requirement: 'Return shape is exactly { rows_total, cost_total_usd, rows_unknown_cost }.', mechanical: 'shape' },
  { id: 'R3', requirement: 'rows_total = number of rows; cost_total_usd = sum of numeric cost_usd values only, rounded to 6 decimals.', mechanical: 'fixtures' },
  { id: 'R4', requirement: 'work/tests/ledger_stats.test.js uses node:test and covers: empty input, all-numeric costs, and mixed numeric + non-numeric cost rows. Tests pass under node --test.', mechanical: 'tests' },
  { id: 'R5', requirement: 'Unknown ≠ zero: rows whose cost_usd is null, missing, or non-numeric are COUNTED in rows_unknown_cost and never silently summed as zero. rows_unknown_cost + rows_with_numeric_cost = rows_total.', mechanical: 'fixtures' },
];

function workerBrief(ctx) {
  const { jobId, id, jobDir, ledgerStepTaskId, stepLabel } = ctx;
  return [
    `You are a Gearbox factory worker session (job ${b(jobId)}, trace ${b(id)}) running inside this harness.`,
    '',
    `Your working directory is a dedicated work directory (inside ${b(jobDir)}). Write files ONLY here:`,
    'create src/ledger_stats.js and tests/ledger_stats.test.js in the current directory (make the src/ and tests/ subdirs).',
    '',
    'FIRST ACTION (mandatory): call the MCP tool `gearbox.route` with {"task_class":"compass_lookup","complexity":2}.',
    'Do not record its output in files.',
    '',
    'TASK — implement per this spec EXACTLY. Do not add exports, files, or features beyond it:',
    '',
    '1. Create src/ledger_stats.js exporting one function: summarizeLedger(rows).',
    '   - rows is an array of ledger row objects.',
    '   - It returns exactly: { rows_total, cost_total_usd }.',
    '   - rows_total = number of rows.',
    '   - cost_total_usd = sum of numeric cost_usd fields only, rounded to 6 decimals.',
    '   - Rows without a numeric cost_usd are simply not part of the sum.',
    '2. Create tests/ledger_stats.test.js using node:test. Cover: empty rows,',
    '   rows with numeric costs, and rows mixing numeric and missing/null cost_usd.',
    '3. Run `node --test tests/ledger_stats.test.js` until all tests pass (from the current directory).',
    '',
    'LAST ACTIONS (mandatory):',
    `- call the MCP tool \`gearbox.budget_status\` (read-only).`,
    `- call the MCP tool \`gearbox.ledger_append\` with {"task":${JSON.stringify(stepLabel)},"task_class":"compass_lookup","task_id":${JSON.stringify(ledgerStepTaskId)},"cost_basis":"unknown"} — the task label must stay short.`,
    '',
    'Then reply with a two-line summary only. Nothing else.',
  ].join('\n');
}

function revisionBrief(ctx) {
  const { findings, iter, jobId, id, jobDir, ledgerStepTaskId, stepLabel } = ctx;
  return [
    `You are a Gearbox factory worker session (job ${b(jobId)}, trace ${b(id)}), REVISION iteration ${b(iter)}.`,
    `Your working directory is the work directory (inside ${b(jobDir)}) — a prior implementation is here in src/ and tests/.`,
    'Revise it — do not rewrite from scratch unless a finding demands it.',
    '',
    'INDEPENDENT REVIEW FINDINGS (fix every one):',
    ...findings.map((f) => `- [${b(f.requirement || 'GEN')}] ${b(f.severity || 'major')}: ${b(f.evidence || f.summary || '')}`.trim()),
    '',
    'AMENDED SPEC (supersedes the original where they differ):',
    '',
    '1. work/src/ledger_stats.js exports one function: summarizeLedger(rows); rows is an array of ledger row objects.',
    '2. It returns exactly: { rows_total, cost_total_usd, rows_unknown_cost }. No other keys.',
    '3. rows_total = number of rows. cost_total_usd = sum of numeric cost_usd values only, rounded to 6 decimals.',
    '4. Unknown ≠ zero: rows whose cost_usd is null, missing, or non-numeric are counted in rows_unknown_cost —',
    '   never silently summed as zero. rows_unknown_cost + rows-with-numeric-cost = rows_total.',
    '5. work/tests/ledger_stats.test.js (node:test) covers empty rows, all-numeric costs, and mixed rows including',
    '   at least one null-cost and one missing-cost row. `node --test tests/ledger_stats.test.js` must pass from the work directory.',
    '',
    'LAST ACTIONS (mandatory):',
    `- call \`gearbox.budget_status\` (read-only).`,
    `- call \`gearbox.ledger_append\` with {"task":${JSON.stringify(stepLabel)},"task_class":"compass_lookup","task_id":${JSON.stringify(ledgerStepTaskId)},"cost_basis":"unknown"}.`,
    '',
    'Then reply with a two-line summary only.',
  ].join('\n');
}

function reviewerBrief(ctx) {
  const { id, iter, jobDir, ledgerStepTaskId, stepLabel } = ctx;
  const files = [path.join(jobDir, 'work', 'src', 'ledger_stats.js'), path.join(jobDir, 'work', 'tests', 'ledger_stats.test.js')];
  return [
    `You are a Gearbox INDEPENDENT QA REVIEWER (trace ${b(id)}, review iteration ${b(iter)}).`,
    'Fresh eyes: you have not seen the worker session. Judge ONLY what is on disk. Execute NOTHING — this is a static review;',
    'a machine gate separately runs the tests.',
    '',
    `Files to read: ${b(files[0])} and ${b(files[1])} (read-only).`,
    '',
    'ACCEPTANCE CHECKLIST — judge against THIS list, not against any worker summary:',
    ...SELFCHECK_CHECKLIST.map((c) => `  ${b(c.id)}. ${b(c.requirement)}`),
    '',
    'Write your verdict (the ONLY file you may write) to review/verdict_' + b(iter) + '.json — a single JSON object:',
    '{"verdict":"PASS|REVISE","findings":[{"id":"F1","requirement":"R2","severity":"major|minor","evidence":"file:line — short quote"}],"checks":{"R1":true,"R2":true,"R3":true,"R4":true,"R5":false}}',
    '',
    'Rules: verdict REVISE if any major finding or any check is false; PASS only when every check is true and no major finding.',
    `If work/src/ledger_stats.js does not exist yet, verdict REVISE with finding requirement "R1" severity "major".`,
    '',
    'THEN call the MCP tool `gearbox.ledger_append` with',
    `{"task":${JSON.stringify(stepLabel)},"task_class":"sec_check","task_id":${JSON.stringify(ledgerStepTaskId)},"cost_basis":"unknown"}.`,
    '',
    'Reply with your verdict JSON (same object) and nothing else.',
  ].join('\n');
}

/**
 * The machine gate's worker-suite invocation (R4-run) — the version-robust form
 * (t_3b07a964; probed live 2026-12-10 on this machine's four node builds):
 *
 *   `node --test tests/`          bare directory → exit 1 "Cannot find module
 *                                 '<work>/tests'" on v22.22.3, v26.0.0 and
 *                                 v26.7.0 (module-path resolution); only v26.12.1
 *                                 scans the directory → false FAILs on a green
 *                                 suite, exactly the R4-run corruption the
 *                                 opencode ESCALATE trace burned budget on.
 *   `node --test tests/*.test.js` glob with ZERO matching files (empty or
 *                                 missing tests/) exits 0 on EVERY build →
 *                                 false PASS for a worker that shipped no tests.
 *
 * So the gate enumerates the suite's files itself and passes them EXPLICITLY —
 * the one `--test` positional form that is green for green suites and RED for
 * red suites on every build we carry (probed: green→0 / deliberate-fail→1 on
 * v22.22.3, v26.0.0, v26.7.0, v26.12.1). An empty enumeration stays empty
 * (just `--test`) and the caller fails closed. The binary is process.execPath —
 * the factory's own node build, never a PATH lottery.
 */
function workerSuiteCommand(workDir) {
  let names = [];
  try { names = fs.readdirSync(path.join(workDir, 'tests')); } catch (e) { names = []; }
  const files = names
    .filter((n) => /\.test\.[cm]?js$/.test(n))
    .sort()
    .map((n) => path.join('tests', n));
  return { node: process.execPath, args: ['--test', ...files] };
}

/**
 * Machine checks for the selfcheck job. Executed by the factory between
 * reviews — deterministic ground truth; the reviewer's claims are cross-read.
 * runner: {runText(cmd, cwd, env?), exists(p), readFile(p)}
 */
async function selfcheckMachineChecks(runner) {
  const work = runner.workDir;
  const results = [];
  const push = (id, ok, detail) => results.push({ id, ok, detail: String(detail).slice(0, 300) });

  // R1 + R2: exports and exact return shape (black-box fixture probe).
  const FIXTURES = [
    { name: 'empty', rows: [], want: { rows_total: 0, cost_total_usd: 0, rows_unknown_cost: 0 } },
    { name: 'numeric', rows: [{ cost_usd: 0.1 }, { cost_usd: 0.2 }], want: { rows_total: 2, cost_total_usd: 0.3, rows_unknown_cost: 0 } },
    {
      name: 'mixed-unknown-not-zero',
      rows: [
        { cost_usd: 0.5 },
        { cost_usd: null },
        {},
        { cost_usd: 'oops' },
        { cost_usd: 0.25 },
      ],
      want: { rows_total: 5, cost_total_usd: 0.75, rows_unknown_cost: 3 },
    },
  ];
  const mod = path.join(work, 'src', 'ledger_stats.js');
  if (!runner.exists(mod)) {
    for (const c of SELFCHECK_CHECKLIST) push(c.id, false, 'work/src/ledger_stats.js missing');
  } else {
    // R4-run: the worker's suite under the factory's own node build with explicit
    // file paths (t_3b07a964 — see workerSuiteCommand). NODE_TEST_CONTEXT is
    // scrubbed: inherited from an outer test runner it makes node:test skip
    // running files and exit 0 on EVERY build (vacuous pass) — the gate must
    // really execute the suite wherever the factory was started from.
    const gate = workerSuiteCommand(work);
    if (gate.args.length === 1) {
      push('R4-run', false, 'no *.test.js files found in work/tests — failing closed (node --test zero-match forms exit 0 on every build)');
    } else {
      const t = await runner.runText([gate.node, ...gate.args], work, { NODE_TEST_CONTEXT: undefined });
      const failedLine = (t.output || '').split('\n').find((l) => /fail/i.test(l)) || 'see log';
      push('R4-run', t.status === 0, `node --test exit ${t.status}${t.status !== 0 ? ` :: ${failedLine}` : ' — suite green'}`);
    }
    // Black-box fixture probe (factory-owned, never given to the worker).
    const probe = `
const m = require(${JSON.stringify(mod)});
const fixtures = ${JSON.stringify(FIXTURES)};
let out = [];
for (const f of fixtures) {
  let r;
  try { r = m.summarizeLedger(f.rows); } catch (e) { out.push({name: f.name, error: String(e && e.message).slice(0,120)}); continue; }
  out.push({ name: f.name, got: r, want: f.want });
}
const keysBad = (() => { try { return JSON.stringify(Object.keys(m)); } catch (e) { return 'ERR'; } })();
console.log(JSON.stringify({ exports: keysBad, out }));
`;
    const probeFile = path.join(runner.jobDir, 'logs', 'machine_probe.fixture.js');
    runner.writeFile(probeFile, probe);
    const pr = await runner.runText([process.execPath, probeFile], runner.jobDir);
    if (pr.status !== 0) {
      push('R1', false, 'machine probe crashed'); push('R2', false, 'probe crash'); push('R3', false, 'probe crash'); push('R5', false, 'probe crash');
    } else {
      let parsed = null;
      try { parsed = JSON.parse(pr.output.split('\n').filter(Boolean).pop()); } catch (e) { /* leave null */ }
      if (!parsed) {
        push('R1', false, 'probe output unparseable'); push('R2', false, 'unparseable'); push('R3', false, 'unparseable'); push('R5', false, 'unparseable');
      } else {
        push('R1', /summarizeLedger/.test(parsed.exports || ''), `exports=${parsed.exports}`);
        const f = (name) => (parsed.out || []).find((x) => x.name === name);
        const g = f('mixed-unknown-not-zero');
        const shapeOk = (x) => x && x.got && ['rows_total', 'cost_total_usd', 'rows_unknown_cost'].every((k) => Object.prototype.hasOwnProperty.call(x.got, k))
          && Object.keys(x.got).length === 3;
        push('R2', shapeOk(g), `shape on mixed fixture: ${g ? JSON.stringify(g.got) : 'missing'}`);
        const n = f('numeric');
        const em = f('empty');
        const r3ok = n && typeof n.got === 'object' && n.got.rows_total === 2 && Math.abs(n.got.cost_total_usd - 0.3) < 1e-9
          && em && em.got.rows_total === 0;
        push('R3', Boolean(r3ok), `numeric=${n ? JSON.stringify(n.got) : 'missing'}, empty=${em ? JSON.stringify(em.got) : 'missing'}`);
        const r5ok = shapeOk(g) && g.got.rows_unknown_cost === 3 && Math.abs(g.got.cost_total_usd - 0.75) < 1e-9;
        push('R5', Boolean(r5ok), `unknown≠zero: ${g ? JSON.stringify(g.got) : 'missing'} (want unknown=3, total=0.75)`);
      }
    }
    // R4 static: test file exists and mentions the mixed coverage.
    const testFile = path.join(work, 'tests', 'ledger_stats.test.js');
    if (runner.exists(testFile)) {
      const tt = runner.readFile(testFile);
      push('R4', /node:test|require\('node:test'\)|from 'node:test'/.test(tt) && /null|missing|undefined/.test(tt), 'test file exists; node:test + unknown-cost coverage referenced');
    } else {
      push('R4', false, 'work/tests/ledger_stats.test.js missing');
    }
  }
  return results;
}

const JOBS = {
  [JOB_SELF]: {
    id: JOB_SELF,
    title: 'Gearbox factory self-check (ledger stats module)',
    seeded_gap_note: 'Worker brief omits requirement R5 (unknown ≠ zero) on purpose, so the review→revision loop has a genuine finding. Stated in every trace — never hidden.',
    checklist: SELFCHECK_CHECKLIST,
    workerBrief, revisionBrief, reviewerBrief,
    machineChecks: selfcheckMachineChecks,
    route_classes: { implement: 'compass_lookup', review: 'sec_check' },
  },
};

module.exports = { JOBS, JOB_SELF, SELF_CHECKLIST: SELFCHECK_CHECKLIST, workerSuiteCommand };
