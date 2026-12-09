'use strict';

/**
 * Magic Onboarding tests (t_c830adb8) — node --test, zero dependencies.
 *
 * Covers: harness auto-detection (+fallback question contract), EnMaaS gate
 * injection, fleet spawn chain (Orchestrator→Bot Spawner→rest) with reuse
 * semantics, reference-table build from the real published benchmarks,
 * activation-map build from a fixture skills library, the router's new
 * reference-table + activation-map tiers, and the full E2E CLI flow in an
 * isolated sandbox (team/budget/fleet roots in tmp dirs).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const REPO = path.join(__dirname, '..');
const { detectHarness, scoreClients, ASK_ONLY } = require(path.join(REPO, 'src', 'harness_detect'));
const { checkRegistration } = require(path.join(REPO, 'src', 'registration'));
const { provisionFleet, renderSoul, loadTeam } = require(path.join(REPO, 'src', 'spawner'));
const { buildReferenceTable, loadReferenceTable, parseBenchmarksMd } = require(path.join(REPO, 'src', 'reference_table'));
const { buildActivationMap, matchClasses } = require(path.join(REPO, 'src', 'activation_map'));
const { routeTask } = require(path.join(REPO, 'src', 'router'));
const { buildConfirmation } = require(path.join(REPO, 'src', 'onboarding'));

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gb-onboarding-'));
}

/** Temporarily set/clear env vars, run fn, restore. */
function withEnv(vars, fn) {
  const saved = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const MARKER_RE = /^(HERMES_|CLAUDECODE|CLAUDE_CODE_|CODEX_|OPENCODE_|GOOSE_|PI_HOME)/;

/**
 * Set the given marker vars and DELETE every other harness-marker var for the
 * duration of fn — the worker session itself runs under HERMES_* markers, so
 * isolation has to remove them, not just add ours.
 */
function isolateMarkers(vars, fn) {
  const toDelete = Object.keys(process.env).filter((k) => MARKER_RE.test(k) && !(k in vars));
  const saved = {};
  for (const k of toDelete) { saved[k] = process.env[k]; delete process.env[k]; }
  return withEnv(vars, () => {
    try { return fn(); }
    finally { Object.assign(process.env, saved); }
  });
}

// ------------------------------------------------------------- detection ----
test('harness detection: env markers auto-pick the right client, no question', () => {
  const cases = [
    [{ HERMES_KANBAN_TASK: 't_x', HERMES_PROFILE: 'scotty' }, 'hermes'],
    [{ CLAUDECODE: '1', CLAUDE_CODE_SSE_PORT: '9' }, 'claude-code'],
    [{ CODEX_HOME: '/x', CODEX_SANDBOX: '1' }, 'codex'],
    [{ OPENCODE_CONFIG: '/x' }, 'opencode'],
    [{ GOOSE_PROVIDER: 'anthropic' }, 'goose'],
  ];
  for (const [vars, want] of cases) {
    isolateMarkers(vars, () => {
      const r = detectHarness({ interactive: false });
      assert.equal(r.client, want, JSON.stringify(vars));
      assert.equal(r.asked, false);
      assert.equal(r.ambiguous, false);
      assert.ok(r.confidence === 'env' || r.confidence === 'process', `confidence ${r.confidence}`);
    });
  }
});

test('harness detection: two families present => ambiguous, ask resolves it', () => {
  isolateMarkers({ HERMES_PROFILE: 'scotty', CLAUDECODE: '1' }, () => {
    const asked = detectHarness({
      interactive: true,
      ask: ({ candidates }) => candidates.find((c) => c.client === 'hermes').client,
    });
    assert.equal(asked.ambiguous, true);
    assert.equal(asked.asked, true);
    assert.equal(asked.client, 'hermes');
    assert.equal(asked.resolved, 'asked');
  });
});

test('harness detection: non-interactive ambiguity defaults honestly, never guesses as fact', () => {
  isolateMarkers({ HERMES_PROFILE: 'scotty', CLAUDECODE: '1' }, () => {
    const r = detectHarness({ interactive: false });
    assert.equal(r.ambiguous, true);
    assert.equal(r.resolved, 'defaulted');
    assert.equal(r.confidence, 'none');
    assert.match(r.note, /--harness/);
  });
});


test('harness detection: ASK_ONLY harnesses (pi, chatgpt-desktop) are never auto-picked', () => {
  assert.deepEqual(ASK_ONLY, ['pi', 'chatgpt-desktop']);
  isolateMarkers({ PI_HOME: '/x' }, () => {
    // PI_HOME is not a marker we honor — nothing env-detectable, so the result
    // can never be a confident pi detection.
    const r = detectHarness({ interactive: false });
    assert.notEqual(r.client, 'pi');
    assert.notEqual(r.confidence, 'env');
  });
});

test('harness detection: explicit flag wins and rejects unknown clients', () => {
  const r = detectHarness({ harness: 'goose' });
  assert.equal(r.client, 'goose');
  assert.equal(r.confidence, 'flag');
  assert.throws(() => detectHarness({ harness: 'skynet' }), /Unknown harness "skynet"/);
});

// ------------------------------------------------------------------ gate ----
test('EnMaaS gate: injected probe composes like the live path (presence only)', () => {
  const unregistered = checkRegistration({ env: {}, keychainProbe: () => false });
  assert.equal(unregistered.registered, false);
  assert.equal(unregistered.source, 'none');
  assert.equal(unregistered.register_url, 'https://harness-configs-b6ab21.pages.redhat.com/');
  assert.match(unregistered.note, /security add-generic-password/);

  const viaEnv = checkRegistration({ env: { ENMAAS_API_KEY: 'x' }, keychainProbe: () => false });
  assert.equal(viaEnv.registered, true);
  assert.equal(viaEnv.source, 'env');

  const viaKeychain = checkRegistration({ env: {}, keychainProbe: () => true });
  assert.equal(viaKeychain.registered, true);
  assert.equal(viaKeychain.source, 'keychain');
  // presence-only contract: the key VALUE never appears in any result field
  const flat = JSON.stringify(viaEnv);
  assert.ok(!flat.includes('x"'), 'no key material leaks into gate results');
});

// ---------------------------------------------------------------- fleet -----
test('fleet: staging pack renders 9 souls with protocol + learning loop; names propagate', () => {
  const root = tmpdir();
  const teamFile = path.join(root, 'team.json');
  fs.copyFileSync(path.join(REPO, 'team.json'), teamFile);
  const team = loadTeam(teamFile);
  team.defaults.scotty.display = 'Number One';
  fs.writeFileSync(teamFile, JSON.stringify(team, null, 2));

  const fleet = path.join(root, 'fleet');
  const manifest = provisionFleet({
    team, teamFile,
    templatesDir: path.join(REPO, 'templates'),
    harness: 'codex',
    applyProfiles: false,
    fleetRoot: fleet,
  });
  assert.equal(manifest.agents.length, 9);
  assert.equal(manifest.counts.staged, 9);
  // chain: stage A = orchestrator + bot spawner; stage B = the other 7
  assert.equal(manifest.stage_a.length, 2);
  assert.equal(manifest.stage_b.length, 7);
  assert.match(manifest.chain, /Number One.*creates Bot Spawner/);

  const tribbleSoul = fs.readFileSync(path.join(fleet, 'tribble', 'SOUL.md'), 'utf8');
  assert.ok(tribbleSoul.includes('Number One'), 'spawner soul references renamed orchestrator');
  assert.ok(tribbleSoul.includes('## Workflow Protocol'));
  assert.ok(tribbleSoul.includes('## Learning Loop'));

  const routerSoul = fs.readFileSync(path.join(fleet, 'data', 'SOUL.md'), 'utf8');
  assert.ok(routerSoul.includes('router-reference-table.json'), 'router soul owns the reference table');
  assert.ok(routerSoul.includes('skills-activation-map.json'), 'router soul owns the activation map');
  const packReadme = fs.readFileSync(path.join(fleet, 'README.md'), 'utf8');
  assert.match(packReadme, /Fleet Pack/);
});

test('fleet: hermes mode creates via CLI stub, then reuses on second run', () => {
  const root = tmpdir();
  const stubRoot = path.join(root, 'profiles');
  fs.mkdirSync(stubRoot, { recursive: true });
  const stub = path.join(root, 'hermes-stub.sh');
  fs.writeFileSync(stub, `#!/bin/sh\nmkdir -p "${stubRoot}/$3"\nexit 0\n`);
  fs.chmodSync(stub, 0o755);
  process.env.STUB = stub;

  const team = loadTeam(path.join(REPO, 'team.json'));
  const opts = {
    team,
    teamFile: path.join(REPO, 'team.json'),
    templatesDir: path.join(REPO, 'templates'),
    harness: 'hermes',
    applyProfiles: true,
    profilesRoot: stubRoot,
    hermesBin: stub,
  };
  const first = provisionFleet({ ...opts });
  assert.equal(first.counts.created, 9, JSON.stringify(first.counts));
  const createdIds = first.agents.map((a) => a.id);
  assert.ok(createdIds.includes('picard') && createdIds.includes('default'), 'profile IDs come from team.json, not display names');

  const second = provisionFleet({ ...opts });
  assert.equal(second.counts.reused, 9, 'second run reuses every profile — reuse before create');
  assert.equal(second.counts.created, undefined);
});

test('fleet: hermes CLI failure is recorded honestly, not faked', () => {
  const root = tmpdir();
  const failStub = path.join(root, 'fail-stub.sh');
  fs.writeFileSync(failStub, '#!/bin/sh\nexit 1\n');
  fs.chmodSync(failStub, 0o755);
  const team = loadTeam(path.join(REPO, 'team.json'));
  const manifest = provisionFleet({
    team,
    teamFile: path.join(REPO, 'team.json'),
    templatesDir: path.join(REPO, 'templates'),
    harness: 'hermes',
    applyProfiles: true,
    profilesRoot: path.join(root, 'profiles'),
    hermesBin: failStub,
  });
  assert.equal(manifest.counts['create-failed'], 9);
  for (const a of manifest.agents) assert.match(a.error, /hermes profile create exited 1/);
});

test('fleet: template variable drift is a hard error', () => {
  const team = loadTeam(path.join(REPO, 'team.json'));
  assert.throws(() => renderSoul('You answer to {{ghost}}.', team), /TEMPLATE_VARIABLE_DRIFT|unknown agent variable/);
});

// -------------------------------------------------------- reference table ---
test('reference table: parses the real published benchmark table', () => {
  const md = fs.readFileSync(path.join(REPO, 'workforce-budget', 'benchmarks.md'), 'utf8');
  const rows = parseBenchmarksMd(md);
  assert.ok(rows.length >= 10, `expected >= 10 benchmark rows, got ${rows.length}`);
  const glm = rows.find((r) => /glm/i.test(r.display));
  assert.equal(glm.model_id, 'rits/zai-org/glm-5-3');
  const opus = rows.find((r) => /claude-opus/i.test(r.display));
  assert.equal(opus.provider, 'enmaas-anthropic');
  // The 2026-12-09 sunset edit removed the DeepSeek row from the master table
  // — the parser must not resurrect it.
  assert.ok(!rows.some((r) => /deepseek/i.test(r.display)));
});

test('reference table: offline build writes a router-usable table from published benchmarks', () => {
  const root = tmpdir();
  const budgetDir = path.join(root, 'budget');
  fs.mkdirSync(budgetDir, { recursive: true });
  fs.copyFileSync(path.join(REPO, 'workforce-budget', 'modes.json'), path.join(budgetDir, 'modes.json'));

  const table = buildReferenceTable({ budgetDir, repoRoot: REPO, online: false });
  assert.ok(Object.keys(table.models).length >= 10);
  assert.ok(Object.keys(table.task_classes).length >= 4);
  assert.equal(table.task_classes.pm_triage.model, 'rits/zai-org/glm-5-3');
  assert.equal(table.task_classes.pm_triage.availability, 'published', 'offline rows are labelled published, not live');
  assert.ok(table.caveats.length >= 3, 'pricing caveats travel with the numbers');
  assert.match(table.provenance.published_benchmarks, /NOT measured on our harness/);

  const loaded = loadReferenceTable(budgetDir);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.data.schema_version, table.schema_version);
});

// ---------------------------------------------------------- activation map --
test('activation map: local skills walk maps fixture skills to task classes', () => {
  const root = tmpdir();
  const repoRoot = path.join(root, 'repo'); // fixture repo with a skills library
  fs.mkdirSync(path.join(repoRoot, 'skills', 'extract-decision-options'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'skills', 'extract-decision-options', 'SKILL.md'),
    '---\nname: extract-decision-options\ndescription: Extract decision options with WSJF/RICE scoring\n---\nbody');
  fs.mkdirSync(path.join(repoRoot, 'skills', 'generate-status-report'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'skills', 'generate-status-report', 'SKILL.md'),
    '---\nname: generate-status-report\ndescription: Sprint metrics status report\n---\nbody');
  fs.mkdirSync(path.join(repoRoot, 'skills', 'unrelated-hobby'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'skills', 'unrelated-hobby', 'SKILL.md'),
    '---\nname: unrelated-hobby\ndescription: Something else entirely\n---\nbody');

  const budgetDir = path.join(root, 'budget');
  const harness = 'codex';
  // rootsOverride keeps the test machine-independent (the real machine has
  // other harnesses' skills dirs like ~/.codex/skills installed).
  const map = buildActivationMap({
    budgetDir, repoRoot, harness, online: false,
    rootsOverride: [path.join(repoRoot, 'skills')],
  });

  assert.equal(map.source.includes('local harness skills walk'), true);
  assert.equal(map.counts.total_skills, 3);
  assert.ok(map.tasks.pm_triage.skills.includes('extract-decision-options'));
  assert.ok(map.tasks.ops_summary.skills.includes('generate-status-report'));
  assert.deepEqual(map.unmapped, ['unrelated-hobby']);
  const stored = JSON.parse(fs.readFileSync(path.join(budgetDir, 'skills-activation-map.json'), 'utf8'));
  assert.equal(stored.counts.total_skills, 3);
});

test('activation map: matchClasses is deterministic on tags', () => {
  const { tasks, unmapped } = matchClasses([
    { name: 'red-hat-diagnostics', tags: ['diagnostics'] },
    { name: 'plain-thing', tags: [] },
  ]);
  assert.ok(tasks.compass_lookup.skills.includes('red-hat-diagnostics'));
  assert.deepEqual(unmapped, ['plain-thing']);
});

// ------------------------------------------------------------ router tiers --
test('router: reference-table tier activates when the catalog is unusable', () => {
  const root = tmpdir();
  const budgetDir = path.join(root, 'budget');
  fs.mkdirSync(budgetDir, { recursive: true });
  fs.copyFileSync(path.join(REPO, 'workforce-budget', 'modes.json'), path.join(budgetDir, 'modes.json'));
  buildReferenceTable({ budgetDir, repoRoot: REPO, online: false });

  const pick = routeTask('pm_triage', 2, 100, { budgetDir });
  assert.equal(pick.model, 'rits/zai-org/glm-5-3');
  assert.match(pick.reason, /router-reference-table\.json/);
});

test('router: a healthy live catalog still outranks the reference table', () => {
  const root = tmpdir();
  const budgetDir = path.join(root, 'budget');
  fs.mkdirSync(budgetDir, { recursive: true });
  fs.copyFileSync(path.join(REPO, 'workforce-budget', 'modes.json'), path.join(budgetDir, 'modes.json'));
  buildReferenceTable({ budgetDir, repoRoot: REPO, online: false });
  // install a healthy live catalog: 0600 + live-catalog shape the router trusts
  fs.writeFileSync(path.join(budgetDir, 'live-catalog.json'), JSON.stringify({
    degraded: false,
    refreshed_at: new Date().toISOString(),
    models: {
      'rits/zai-org/glm-5-3': { provider: 'enmaas-chat', routing_tier: 'high-volume', price_usd_per_mtok: { in: 0.3, out: 0.4 } },
    },
  }));
  fs.chmodSync(path.join(budgetDir, 'live-catalog.json'), 0o600);

  const pick = routeTask('pm_triage', 2, 100, { budgetDir });
  assert.equal(pick.model, 'rits/zai-org/glm-5-3');
  assert.match(pick.reason, /matrix winner/);
  assert.doesNotMatch(pick.reason, /router-reference-table/);
});

test('router: skills fall back to the activation map when live-skills is unusable', () => {
  const root = tmpdir();
  const budgetDir = path.join(root, 'budget');
  fs.mkdirSync(budgetDir, { recursive: true });
  fs.copyFileSync(path.join(REPO, 'workforce-budget', 'modes.json'), path.join(budgetDir, 'modes.json'));
  fs.writeFileSync(path.join(budgetDir, 'skills-activation-map.json'), JSON.stringify({
    schema_version: 1,
    tasks: { pm_triage: { label: 'x', skills: ['extract-decision-options'] } },
  }));

  const pick = routeTask('pm_triage', 2, 100, { budgetDir });
  assert.deepEqual(pick.skills_used, ['extract-decision-options']);
});

// ------------------------------------------------------- confirmation text --
test('confirmation: staged fleet reports its generated path without claiming host verification', () => {
  const team = loadTeam(path.join(REPO, 'team.json'));
  const fleetRoot = '/tmp/gearbox-fleet/codex';
  const text = buildConfirmation({
    orchName: 'Number One',
    team,
    harness: { display: 'Codex', client: 'codex' },
    gate: { source: 'keychain' },
    manifest: {
      mode: 'staging',
      counts: { staged: 3 },
      agents: [
        { display: 'Number One', role: 'Main Orchestrator' },
        { display: 'Router Agent', role: 'Router' },
        { display: 'Tribble', role: 'Bot Spawner' },
      ],
    },
    table: { models: { a: { availability: 'live' }, b: {} } },
    activationMap: { counts: { total_skills: 12, mapped: 5, task_classes: 4 } },
    selfTest: { passed: 7, checks: [1, 2, 3, 4, 5, 6, 7] },
    fleetRoot,
  });

  assert.match(text, /Fleet staged for Codex/);
  assert.match(text, new RegExp(fleetRoot));
  assert.match(text, /staged 3/);
  assert.match(text, /This onboarding run did not verify the host connection\./);
  assert.match(text, /Connect Gearbox to your host and call gearbox\.verify from that host to check the advisory integration\. This does not verify agent delegation or routed model execution\./);
  assert.doesNotMatch(text, /install → verify → ledger loop/);
  assert.doesNotMatch(text, /You're live|awake|Just sit back and delegate|right specialist delivers|Rename anyone later|hermes profile rename/i);
  assert.doesNotMatch(text, /host (?:is|was) (?:connected|disconnected)/i);
});

test('confirmation: Hermes reports profile provisioning and local checks without execution claims', () => {
  const team = loadTeam(path.join(REPO, 'team.json'));
  const text = buildConfirmation({
    orchName: 'Number One',
    team,
    harness: { display: 'Hermes Agent', client: 'hermes' },
    gate: { source: 'keychain' },
    manifest: {
      mode: 'hermes',
      counts: { created: 1, reused: 2 },
      agents: [
        { display: 'Number One', role: 'Main Orchestrator' },
        { display: 'Router Agent', role: 'Router' },
        { display: 'Tribble', role: 'Bot Spawner' },
      ],
    },
    table: { models: { a: { availability: 'live' }, b: {} } },
    activationMap: { counts: { total_skills: 12, mapped: 5, task_classes: 4 } },
    selfTest: { passed: 7, checks: [1, 2, 3, 4, 5, 6, 7] },
  });

  assert.match(text, /Hermes fleet profile provisioning completed/);
  assert.match(text, /created 1 · reused 2/);
  assert.match(text, /verified profile provisioning and local setup checks only/);
  assert.match(text, /did not verify delegation or model execution/);
  assert.doesNotMatch(text, /You're live|awake|Just sit back and delegate|right specialist delivers|Rename anyone later|hermes profile rename/i);
});

// ------------------------------------------------------------ full E2E ------
test('E2E: the whole magic flow green in an isolated sandbox (one prompt contract, gate, fleet, table, map, self-test)', () => {
  const root = tmpdir();
  const teamFile = path.join(root, 'team.json');
  fs.copyFileSync(path.join(REPO, 'team.json'), teamFile);

  const r = spawnSync(process.execPath, [path.join(REPO, 'src', 'onboarding.js'),
    '--json',
    '--orch', 'Test Pilot',
    '--harness', 'hermes',
    '--stage-only',
    '--team-file', teamFile,
    '--fleet-root', path.join(root, 'fleet'),
    '--budget-dir', path.join(root, 'budget'),
    '--offline',
    '--skip-registration-gate',
  ], { encoding: 'utf8', timeout: 120000 });

  assert.equal(r.status, 0, `E2E exit ${r.status}: ${(r.stderr || '').slice(0, 400)}`);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.orchestrator, 'Test Pilot');
  assert.equal(out.fleet.agents.length, 9);
  assert.equal(out.selfTest.failed, 0, JSON.stringify(out.selfTest.checks.filter((c) => !c.ok)));

  // the ONE-prompt contract: interactive prompts never fired in --json mode
  const harnessStep = out.steps.find((s) => s.id === 'harness');
  assert.match(harnessStep.detail, /Hermes Agent/);

  // artifacts on disk
  for (const f of ['router-reference-table.json', 'skills-activation-map.json', 'fleet-manifest.json']) {
    assert.ok(fs.existsSync(path.join(root, 'budget', f)), `${f} written`);
  }
  const packReadme = fs.readFileSync(path.join(root, 'fleet', 'README.md'), 'utf8');
  assert.match(packReadme, /Test Pilot/);

  // Router can reference the fresh table through the cross-harness MCP CLI
  const mcp = spawnSync(process.execPath, [path.join(REPO, 'src', 'mcp.js'), 'gearbox.route', '--json', '{"task_class":"pm_triage"}'], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, GEARBOX_BUDGET_DIR: path.join(root, 'budget') },
  });
  assert.equal(mcp.status, 0);
  assert.match(mcp.stdout, /"model":\s*"rits\/zai-org\/glm-5-3"/);
}, { timeout: 180000 });

test('E2E: unregistered Associate is stopped at the gate with the registration URL and zero writes', async () => {
  const root = tmpdir();
  const budgetDir = path.join(root, 'budget');
  const teamFile = path.join(root, 'team.json');
  fs.copyFileSync(path.join(REPO, 'team.json'), teamFile);
  const before = fs.readdirSync(root);

  // Injection drives the REAL code path with a probe that reports absent —
  // identical to a machine with no key and no env var.
  const { runMagic } = require(path.join(REPO, 'src', 'onboarding'));
  const blocked = await runMagic({
    orch: 'Nobody', harness: 'hermes', stageOnly: true, json: true, offline: true,
    teamFile, budgetDir, fleetRoot: path.join(root, 'fleet'),
    gateEnv: {}, gateKeychainProbe: () => false,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.exitCode, 1);
  assert.equal(blocked.blocked, 'enmaas-registration');
  assert.equal(blocked.gate.register_url, 'https://harness-configs-b6ab21.pages.redhat.com/');
  assert.ok(!fs.existsSync(path.join(budgetDir, 'router-reference-table.json')), 'gate must block all writes');
  assert.ok(!fs.existsSync(path.join(root, 'fleet')), 'no fleet before registration');
  assert.deepEqual(before, fs.readdirSync(root), 'the sandbox dir is untouched by the gate');
});
