'use strict';

/**
 * Context Engine linking tests (t_e9a1169e) — node --test, zero dependencies.
 *
 * Covers the --with-context contract end to end:
 *   - detection (~/.context-engine/mcp_server.py + config.yaml), incl. the
 *     GEARBOX_CONTEXT_ENGINE_DIR isolation override
 *   - the clone one-liner (fresh machine + half-installed repo variant)
 *   - idempotent text surgery on Hermes profile config.yaml (existing bytes,
 *     ${env:…} interpolations, foreign indents, existing entries untouched)
 *   - wiring per harness: live Hermes profiles vs staged pack notes
 *   - the offer/consent/clone loop (consent runs it, decline doesn't, a clone
 *     that leaves no MCP bridge is reported loudly — never faked)
 *   - E2E: src/onboarding.js --with-context in isolated sandboxes, CE present
 *     (wired + idempotent re-run) and CE missing (one-liner, zero writes)
 *   - integration: the REAL ./scripts/install.sh --with-context in a sandbox
 *     HOME, both CE cases, with the repo proven byte-untouched
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

const REPO = path.join(__dirname, '..');
const {
  CE_REPO_URL,
  detectContextEngine,
  cloneOneLiner,
  wireHermesConfig,
  buildHostNote,
  probeServer,
  wireContextEngine,
  contextCounts,
} = require(path.join(REPO, 'src', 'context_engine'));
const { runMagic } = require(path.join(REPO, 'src', 'onboarding'));

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gb-context-'));
}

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

/** A minimal but real Context Engine runtime fixture. */
function makeCeFixture(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mcp_server.py'), '#!/usr/bin/env python3\n# CE MCP bridge (stdio)\n');
  fs.writeFileSync(path.join(dir, 'config.yaml'), 'identity:\n  soul: /tmp/SOUL.md\nserver:\n  port: 8850\n  host: 127.0.0.1\n');
  return dir;
}

const CONFIG_NO_SECTION = [
  'model:',
  '  default: rits/zai-org/glm-5-3',
  '  provider: enmaas-chat',
  'providers:',
  '  enmaas-chat:',
  '    base_url: https://api.enmaas.devshift.net/v1',
  '    key_env: ENMAAS_API_KEY',
].join('\n') + '\n';

const CONFIG_WITH_SECTION = [
  'model:',
  '  default: rits/zai-org/glm-5-3',
  'mcp_servers:',
  '  gaia:',
  '    type: http',
  '    url: http://127.0.0.1:8202/mcp',
  '    timeout: 120',
  '    headers:',
  '      Authorization: "Bearer ${env:GAIA_MCP_TOKEN}"',
  'agent:',
  '  reasoning_effort: max',
].join('\n') + '\n';

// ------------------------------------------------------------ detection ----
test('detection: present ⇔ mcp_server.py + config.yaml (both, at the dir given)', () => {
  const root = tmpdir();
  const present = detectContextEngine({ engineDir: makeCeFixture(path.join(root, 'ce')) });
  assert.equal(present.present, true);
  assert.deepEqual(present.missing, []);

  const empty = detectContextEngine({ engineDir: path.join(root, 'empty') });
  fs.mkdirSync(empty.dir, { recursive: true });
  assert.equal(empty.present, false);

  const partial = path.join(root, 'partial');
  fs.mkdirSync(partial, { recursive: true }); // mcp_server.py only — not enough
  fs.writeFileSync(path.join(partial, 'mcp_server.py'), '#!/usr/bin/env python3\n');
  const p = detectContextEngine({ engineDir: partial });
  assert.equal(p.present, false);
  assert.deepEqual(p.missing, ['config.yaml']);
});

test('detection: GEARBOX_CONTEXT_ENGINE_DIR overrides the default', () => {
  const root = tmpdir();
  withEnv({ GEARBOX_CONTEXT_ENGINE_DIR: path.join(root, 'env-ce') }, () => {
    const d = detectContextEngine({});
    assert.equal(d.dir, path.join(root, 'env-ce'));
    assert.equal(d.present, false);
    makeCeFixture(path.join(root, 'env-ce'));
    assert.equal(detectContextEngine({}).present, true);
  });
});

// ------------------------------------------------------------ one-liner ----
test('one-liner: fresh machine clones + setups; a cloned repo only needs setup', () => {
  const root = tmpdir();
  const fresh = cloneOneLiner({ repoDir: path.join(root, 'context-engine') });
  assert.equal(fresh, `git clone ${CE_REPO_URL} ${path.join(root, 'context-engine')} && cd ${path.join(root, 'context-engine')} && python3 setup.py`);

  const cloned = path.join(root, 'context-engine');
  fs.mkdirSync(cloned, { recursive: true });
  fs.writeFileSync(path.join(cloned, 'setup.py'), '#!/usr/bin/env python3\n');
  assert.equal(cloneOneLiner({ repoDir: cloned }), `cd ${cloned} && python3 setup.py`);
});

// --------------------------------------------------- hermes config surgery --
test('wireHermesConfig: appends a section when none exists, preserves bytes', () => {
  const w = wireHermesConfig(CONFIG_NO_SECTION, 'context-engine', 'python3 /ce/mcp_server.py');
  assert.equal(w.action, 'wired');
  assert.ok(w.text.startsWith(CONFIG_NO_SECTION), 'original bytes untouched');
  assert.ok(w.text.includes('mcp_servers:\n  context-engine:\n    command: python3 /ce/mcp_server.py\n'));
});

test('wireHermesConfig: inserts under an existing section without touching ${env:…} or siblings', () => {
  const w = wireHermesConfig(CONFIG_WITH_SECTION, 'context-engine', 'python3 /ce/mcp_server.py');
  assert.equal(w.action, 'wired');
  const lines = w.text.split('\n');
  const at = lines.indexOf('mcp_servers:');
  assert.deepEqual(lines.slice(at, at + 3), ['mcp_servers:', '  context-engine:', '    command: python3 /ce/mcp_server.py']);
  assert.ok(w.text.includes('Bearer ${env:GAIA_MCP_TOKEN}'), 'env interpolation preserved');
  assert.ok(w.text.includes('  gaia:'), 'sibling entry preserved');
  assert.ok(w.text.endsWith('\n'));
});

test('wireHermesConfig: idempotent — an existing entry is reported, bytes identical', () => {
  const once = wireHermesConfig(CONFIG_WITH_SECTION, 'context-engine', 'python3 /ce/mcp_server.py');
  const again = wireHermesConfig(once.text, 'context-engine', 'python3 /ce/mcp_server.py');
  assert.equal(again.action, 'already');
  assert.strictEqual(again.text, once.text);
});

test('wireHermesConfig: mirrors a foreign entry indent instead of guessing 2 spaces', () => {
  const four = 'mcp_servers:\n    gaia:\n        type: http\nmodel:\n  default: x\n';
  const w = wireHermesConfig(four, 'context-engine', 'python3 /ce/mcp_server.py');
  assert.equal(w.action, 'wired');
  assert.ok(w.text.includes('    context-engine:\n      command: python3 /ce/mcp_server.py'));
});

test('wireHermesConfig: a mcp_servers key with an unrecognized shape is skipped honestly', () => {
  const w = wireHermesConfig('mcp_servers: {}\nmodel:\n  default: x\n', 'context-engine', 'python3 /ce/mcp_server.py');
  assert.equal(w.action, 'skipped');
  assert.match(w.reason, /not guessing/);
});

test('wireHermesConfig: the real live scotty config shape is handled (fixture copy)', () => {
  const live = path.join(os.homedir(), '.hermes', 'profiles', 'scotty', 'config.yaml');
  if (!fs.existsSync(live)) return; // not this machine — the fixtures above cover the shapes
  const text = fs.readFileSync(live, 'utf8');
  const w1 = wireHermesConfig(text, 'context-engine', `python3 ${os.homedir()}/.context-engine/mcp_server.py`);
  if (w1.action === 'already') {
    // scotty is already wired on a live machine — bytes must be untouched
    assert.strictEqual(w1.text, text);
  } else {
    // a machine that has CE but scotty unwired: wire once, then idempotent
    assert.equal(w1.action, 'wired');
    const w2 = wireHermesConfig(w1.text, 'context-engine', `python3 ${os.homedir()}/.context-engine/mcp_server.py`);
    assert.equal(w2.action, 'already');
    assert.strictEqual(w2.text, w1.text);
  }
});

// ------------------------------------------------------- wiring per host ----
function manifestFixture(profilesRoot, ids = ['scotty', 'tribble', 'data']) {
  fs.mkdirSync(profilesRoot, { recursive: true });
  return {
    agents: ids.map((id) => {
      const target = path.join(profilesRoot, id);
      fs.mkdirSync(target, { recursive: true });
      return { id, display: id, target };
    }),
  };
}

test('wireContextEngine: hermes live mode wires every fleet profile config idempotently', async () => {
  const root = tmpdir();
  const ce = makeCeFixture(path.join(root, 'ce'));
  const manifest = manifestFixture(path.join(root, 'profiles'));
  // three states: no-section, with-section, and one with NO config.yaml
  fs.writeFileSync(path.join(root, 'profiles', 'scotty', 'config.yaml'), CONFIG_NO_SECTION);
  fs.writeFileSync(path.join(root, 'profiles', 'tribble', 'config.yaml'), CONFIG_WITH_SECTION);
  // data/ gets no config.yaml on purpose

  const r = await wireContextEngine({ harness: 'hermes', applyProfiles: true, manifest, engineDir: ce, probe: false });
  assert.equal(r.action, 'wired');
  assert.equal(r.present, true);
  assert.deepEqual(r.profiles.map((p) => `${p.id}:${p.action}`), ['scotty:wired', 'tribble:wired', 'data:skipped']);
  assert.match(r.profiles[2].reason, /no config\.yaml/);

  const before = fs.readFileSync(path.join(root, 'profiles', 'scotty', 'config.yaml'), 'utf8');
  const r2 = await wireContextEngine({ harness: 'hermes', applyProfiles: true, manifest, engineDir: ce, probe: false });
  assert.deepEqual(r2.profiles.map((p) => `${p.id}:${p.action}`), ['scotty:already', 'tribble:already', 'data:skipped']);
  assert.strictEqual(fs.readFileSync(path.join(root, 'profiles', 'scotty', 'config.yaml'), 'utf8'), before, 'idempotent re-run is byte-stable');
});

test('wireContextEngine: staged harnesses get the exact host wiring note in the pack', async () => {
  const root = tmpdir();
  const ce = makeCeFixture(path.join(root, 'ce'));
  const cases = {
    'claude-code': /claude mcp add context-engine --scope user -- python3 .*ce\/mcp_server\.py/,
    'codex': /codex mcp add context-engine -- python3 .*ce\/mcp_server\.py/,
    'opencode': /opencode mcp add context-engine --global -- python3 .*ce\/mcp_server\.py/,
    'goose': /extensions:\n  context-engine:\n    type: stdio\n    command: python3\n    args: \[".*ce\/mcp_server\.py"\]/,
    'pi': /no native MCP/,
  };
  for (const [harness, re] of Object.entries(cases)) {
    const fleetRoot = path.join(root, 'fleet', harness);
    const r = await wireContextEngine({ harness, applyProfiles: false, fleetRoot, engineDir: ce, probe: false });
    assert.equal(r.action, 'wired');
    assert.ok(r.notesFile && fs.existsSync(r.notesFile), `${harness}: note written`);
    const note = fs.readFileSync(r.notesFile, 'utf8');
    assert.match(note, re);
    assert.match(note, new RegExp(CE_REPO_URL.replace(/\./g, '\\.')), `${harness}: note points at the CE repo`);
  }
  // staged hermes gets the YAML snippet + the "live installs do this for you" note
  const hermesNote = buildHostNote('hermes', ce);
  assert.match(hermesNote, /mcp_servers:\n  context-engine:\n    command: python3/);
  assert.match(hermesNote, /apply this automatically/);
});

// ------------------------------------------------------ offer / consent / clone
test('wireContextEngine: CE missing + no consent → offered, one-liner composed, nothing run', async () => {
  const root = tmpdir();
  let ran = false;
  const r = await wireContextEngine({
    harness: 'hermes', applyProfiles: true,
    manifest: manifestFixture(path.join(root, 'profiles')),
    engineDir: path.join(root, 'ce'),          // absent
    repoDir: path.join(root, 'context-engine'), // absent → full clone line
    interactive: true,
    ask: async () => 'n',
    runner: async () => { ran = true; return { status: 0 }; },
    probe: false,
  });
  assert.equal(r.action, 'offered');
  assert.equal(r.present, false);
  assert.equal(r.oneLiner, `git clone ${CE_REPO_URL} ${path.join(root, 'context-engine')} && cd ${path.join(root, 'context-engine')} && python3 setup.py`);
  assert.equal(ran, false, 'a declined offer never runs the clone');
  assert.equal(r.profiles.length, 0, 'nothing is claimed wired');
});

test('wireContextEngine: consented offer runs it, re-detects, and wires the fresh CE', async () => {
  const root = tmpdir();
  const ce = path.join(root, 'ce');
  const manifest = manifestFixture(path.join(root, 'profiles'));
  fs.writeFileSync(path.join(root, 'profiles', 'scotty', 'config.yaml'), CONFIG_NO_SECTION);
  const sawCommand = [];
  const r = await wireContextEngine({
    harness: 'hermes', applyProfiles: true, manifest,
    engineDir: ce,
    repoDir: path.join(root, 'context-engine'),
    interactive: true,
    ask: async () => 'y',
    runner: async (cmd) => {
      sawCommand.push(cmd);
      makeCeFixture(ce); // a successful clone+setup
      return { status: 0 };
    },
    probe: false,
  });
  assert.equal(sawCommand.length, 1);
  assert.match(sawCommand[0], new RegExp(`git clone ${CE_REPO_URL.replace(/\./g, '\\.')}`));
  assert.equal(r.action, 'wired');
  assert.equal(r.present, true);
  assert.deepEqual(r.profiles.map((p) => `${p.id}:${p.action}`), ['scotty:wired', 'tribble:skipped', 'data:skipped']);
  assert.ok(fs.readFileSync(path.join(root, 'profiles', 'scotty', 'config.yaml'), 'utf8').includes('context-engine'));
});

test('wireContextEngine: a successful clone that leaves no MCP bridge is reported, never faked', async () => {
  const root = tmpdir();
  const r = await wireContextEngine({
    harness: 'hermes', applyProfiles: true,
    manifest: manifestFixture(path.join(root, 'profiles')),
    engineDir: path.join(root, 'ce'),           // still absent after "setup"
    repoDir: path.join(root, 'context-engine'),
    interactive: true,
    ask: async () => 'y',
    runner: async () => ({ status: 0 }),
    probe: false,
  });
  assert.equal(r.action, 'clone-ran-bridge-missing');
  assert.equal(r.present, false);
  assert.deepEqual(r.profiles, [], 'no wiring claimed');
});

// ------------------------------------------------------------ server probe --
test('probeServer: any HTTP answer means up; nothing listening means down (localhost only)', async () => {
  const srv = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  assert.equal(await probeServer(`http://127.0.0.1:${port}/`), true, '404 still proves the listener exists');
  srv.close();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(await probeServer(`http://127.0.0.1:1/`, 300), false, 'connection refused is reported as down, fast');
});

// --------------------------------------------------- step detail + red rules --
test('step helpers: offered is green (a deferral), clone failures and bridge gaps are red', () => {
  const { contextStepOk, contextStepDetail } = require(path.join(REPO, 'src', 'onboarding'));
  assert.equal(contextStepOk({ action: 'offered', profiles: [], missing: ['mcp_server.py', 'config.yaml'] }), true);
  assert.equal(contextStepOk({ action: 'clone-failed', profiles: [] }), false);
  assert.equal(contextStepOk({ action: 'clone-ran-bridge-missing', profiles: [] }), false);
  assert.equal(contextStepOk({ action: 'wired', profiles: [{ action: 'wired' }, { action: 'already' }] }), true);
  assert.equal(contextStepOk({ action: 'wired', profiles: [{ action: 'skipped', reason: 'x' }] }), false, 'all-skipped when CE is present is a wiring failure');

  const offered = contextStepDetail({ action: 'offered', engineDir: '/x', missing: ['mcp_server.py'], oneLiner: 'git clone …' }, 'hermes', true);
  assert.match(offered, /not detected at \/x/);
  assert.match(offered, /git clone …/);
  const gap = contextStepDetail({ action: 'clone-ran-bridge-missing', engineDir: '/x', missing: ['mcp_server.py'], cloneExit: 0 }, 'hermes', true);
  assert.match(gap, /does not ship mcp_server\.py/);
});

// ----------------------------------------------------------- E2E sandbox ----
/** A stub `hermes profile create <id>` that behaves like the real one: makes
 *  the profile dir and a config.yaml. FAIL-CLOSED: it refuses to run without
 *  GEARBOX_HERMES_PROFILE_ROOT — a fake hermes must never be able to touch a
 *  real $HOME/.hermes (lesson from the first run of this suite, which leaked). */
function makeHermesStub(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const stub = path.join(dir, 'hermes-stub.sh');
  fs.writeFileSync(stub, [
    '#!/bin/sh',
    '# hermes profile create <id> --description ... (sandboxed stub)',
    'if [ -z "$GEARBOX_HERMES_PROFILE_ROOT" ]; then',
    '  echo "GEARBOX_HERMES_PROFILE_ROOT unset — refusing to touch \$HOME (fail-closed stub)" >&2',
    '  exit 1',
    'fi',
    'PROF="$GEARBOX_HERMES_PROFILE_ROOT/$3"',
    'mkdir -p "$PROF"',
    'printf \'model:\\n  default: rits/zai-org/glm-5-3\\n  provider: enmaas-chat\\n\' > "$PROF/config.yaml"',
    'exit 0',
    '',
  ].join('\n'));
  fs.chmodSync(stub, 0o755);
  return stub;
}

function onboardingEnv(root, stub) {
  return {
    ...process.env,
    GEARBOX_HERMES_BIN: stub,
    GEARBOX_HERMES_PROFILE_ROOT: path.join(root, 'profiles'),
    GEARBOX_CONTEXT_ENGINE_DIR: path.join(root, 'ce'),
    GEARBOX_CONTEXT_REPO_DIR: path.join(root, 'context-engine'), // else the one-liner degrades against the real ~/context-engine
  };
}

function runOnboarding(root, env, extraArgs) {
  return spawnSync(process.execPath, [path.join(REPO, 'src', 'onboarding.js'),
    '--json', '--orch', 'Test Pilot', '--harness', 'hermes',
    '--team-file', path.join(root, 'team.json'),
    '--budget-dir', path.join(root, 'budget'),
    '--offline', '--skip-registration-gate',
    ...extraArgs,
  ], { encoding: 'utf8', timeout: 180000, env });
}

test('E2E: --with-context + CE present → 9 profiles auto-wired, self-test read-back green, idempotent re-run', { timeout: 240000 }, async () => {
  const root = tmpdir();
  fs.copyFileSync(path.join(REPO, 'team.json'), path.join(root, 'team.json'));
  makeCeFixture(path.join(root, 'ce'));
  const stub = makeHermesStub(root);
  const env = onboardingEnv(root, stub);

  const r1 = runOnboarding(root, env, ['--with-context']);
  assert.equal(r1.status, 0, `exit ${r1.status}: ${(r1.stderr || '').slice(0, 500)}`);
  const out1 = JSON.parse(r1.stdout);
  assert.equal(out1.ok, true, JSON.stringify(out1.selfTest.checks.filter((c) => !c.ok)));
  const ctx1 = out1.context;
  assert.equal(ctx1.action, 'wired');
  assert.equal(contextCounts(ctx1).wired, 9, JSON.stringify(ctx1.profiles));
  assert.ok(typeof ctx1.serverUp === 'boolean', 'probe result is a boolean either way (the real CE server may be live on this machine)');

  // every config on disk carries the entry, and the self-test read-back is green
  for (const id of ['scotty', 'tribble', 'picard', 'default', 'worf', 'obrien', 'uhura', 'data', 'scotty-cto']) {
    const text = fs.readFileSync(path.join(root, 'profiles', id, 'config.yaml'), 'utf8');
    assert.match(text, /^ {2}context-engine:\s*$/m, `${id} wired`);
    assert.match(text, new RegExp(`python3 ${path.join(root, 'ce', 'mcp_server.py')}`), `${id} command`);
  }
  const readback = out1.selfTest.checks.find((c) => c.name.includes('reads back'));
  assert.ok(readback && readback.ok, 'context read-back check green');
  assert.match(out1.confirmation, /Context Engine linked/);

  // re-run: profiles reused, nothing rewired, bytes identical
  const snapshots = {};
  for (const id of ['scotty', 'tribble']) snapshots[id] = fs.readFileSync(path.join(root, 'profiles', id, 'config.yaml'), 'utf8');
  const r2 = runOnboarding(root, env, ['--with-context']);
  assert.equal(r2.status, 0, `re-run exit ${r2.status}`);
  const out2 = JSON.parse(r2.stdout);
  assert.equal(out2.ok, true);
  assert.equal(contextCounts(out2.context).already, 9, JSON.stringify(out2.context.profiles));
  assert.equal(contextCounts(out2.context).wired, 0);
  for (const [id, snap] of Object.entries(snapshots)) {
    assert.strictEqual(fs.readFileSync(path.join(root, 'profiles', id, 'config.yaml'), 'utf8'), snap, `${id} byte-stable`);
  }
});

test('E2E: --with-context + CE missing (non-interactive) → install stays green, one-liner printed, zero wiring, zero clones', { timeout: 240000 }, async () => {
  const root = tmpdir();
  fs.copyFileSync(path.join(REPO, 'team.json'), path.join(root, 'team.json'));
  const stub = makeHermesStub(root);
  const env = onboardingEnv(root, stub);

  const r = runOnboarding(root, env, ['--with-context']);
  assert.equal(r.status, 0, `exit ${r.status}: ${(r.stderr || '').slice(0, 500)}`);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, true, 'declining CE is a deferral, not an install failure');
  assert.equal(out.context.action, 'offered');
  assert.match(out.context.oneLiner, new RegExp(`git clone ${CE_REPO_URL.replace(/\./g, '\\.')}`));
  assert.equal(out.context.profiles.length, 0);
  assert.ok(!fs.existsSync(path.join(root, 'context-engine')), 'nothing was cloned non-interactively');
  for (const id of ['scotty', 'tribble']) {
    const text = fs.readFileSync(path.join(root, 'profiles', id, 'config.yaml'), 'utf8');
    assert.doesNotMatch(text, /context-engine/, `${id} untouched`);
  }
});

test('E2E: without --with-context nothing context-related runs (zero behavior change)', { timeout: 240000 }, async () => {
  const root = tmpdir();
  fs.copyFileSync(path.join(REPO, 'team.json'), path.join(root, 'team.json'));
  makeCeFixture(path.join(root, 'ce')); // CE present but the flag is absent
  const stub = makeHermesStub(root);
  const r = runOnboarding(root, onboardingEnv(root, stub), []);
  assert.equal(r.status, 0, `exit ${r.status}`);
  const out = JSON.parse(r.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.context, undefined, 'no context step, no context payload');
  assert.ok(!out.steps.some((s) => s.id === 'context'));
  const text = fs.readFileSync(path.join(root, 'profiles', 'scotty', 'config.yaml'), 'utf8');
  assert.doesNotMatch(text, /context-engine/);
});

test('E2E in runMagic: consented one-liner installs CE and wires it in the same pass; a bridge-less clone turns red', { timeout: 240000 }, async () => {
  // GEARBOX_HERMES_PROFILE_ROOT is what the fail-closed stub keys on — set it
  // for the duration so nothing can ever resolve to the real ~/.hermes.
  const sandboxed = (root, fn) => withEnv({ GEARBOX_HERMES_PROFILE_ROOT: path.join(root, 'profiles') }, fn);
  const root = tmpdir();
  fs.copyFileSync(path.join(REPO, 'team.json'), path.join(root, 'team.json'));
  const stub = makeHermesStub(root);
  const ce = path.join(root, 'ce');
  const base = {
    orch: 'Test Pilot', harness: 'hermes', json: true, offline: true,
    teamFile: path.join(root, 'team.json'),
    budgetDir: path.join(root, 'budget'),
    profilesRoot: path.join(root, 'profiles'),
    hermesBin: stub,
    withContext: true,
    contextEngineDir: ce,
    contextRepoDir: path.join(root, 'context-engine'),
    gateKeychainProbe: () => true,
  };

  // consented runner that "installs" CE (the real runner shells the one-liner)
  const good = await sandboxed(root, () => runMagic({ ...base, contextConsent: true, contextRunner: async () => { makeCeFixture(ce); return { status: 0 }; } }));
  assert.equal(good.ok, true, JSON.stringify((good.selfTest || {}).checks || []));
  assert.equal(good.exitCode, 0);
  assert.equal(good.context.action, 'wired');
  assert.deepEqual(good.context.missing, [], 'missing-list updated after the successful clone');
  assert.equal(contextCounts(good.context).wired, 9, JSON.stringify(good.context.profiles));
  const rb = good.selfTest.checks.find((c) => c.name.includes('reads back'));
  assert.ok(rb && rb.ok, 'read-back check green against the freshly cloned-and-wired CE');

  // same flow, but the "clone" succeeds without producing the MCP bridge —
  // the install must say so loudly instead of shipping a fake green
  const root2 = tmpdir();
  fs.copyFileSync(path.join(REPO, 'team.json'), path.join(root2, 'team.json'));
  const ce2 = path.join(root2, 'ce');
  const bad = await sandboxed(root2, () => runMagic({
    ...base,
    teamFile: path.join(root2, 'team.json'),
    budgetDir: path.join(root2, 'budget'),
    profilesRoot: path.join(root2, 'profiles'),
    contextEngineDir: ce2,
    contextRepoDir: path.join(root2, 'context-engine'),
    contextConsent: true,
    contextRunner: async () => ({ status: 0 }), // runs, installs nothing
  }));
  assert.equal(bad.ok, false, 'a consented CE install that cannot be honored is red');
  assert.equal(bad.exitCode, 3);
  assert.equal(bad.context.action, 'clone-ran-bridge-missing');
  const ctxCheck = bad.selfTest.checks.find((c) => c.name.startsWith('context'));
  assert.ok(ctxCheck && !ctxCheck.ok, 'self-test names the CE gap');
  assert.match(ctxCheck.detail, /clone-ran-bridge-missing/);
});

// ------------------------------------------------ install.sh (real script) ---
/** The real ./scripts/install.sh in a sandbox HOME. Fresh machine conditions:
 *  clean env, no keychain entry reachable, stub `hermes` on PATH. */
function installShEnv(root) {
  const binDir = path.join(root, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const stub = path.join(binDir, 'hermes');
  fs.writeFileSync(stub, [
    '#!/bin/sh',
    'PROF="$HOME/.hermes/profiles/$3"',
    'if [ -n "$GEARBOX_HERMES_PROFILE_ROOT" ]; then PROF="$GEARBOX_HERMES_PROFILE_ROOT/$3"; fi',
    'mkdir -p "$PROF"',
    'printf \'model:\\n  default: rits/zai-org/glm-5-3\\n  provider: enmaas-chat\\n\' > "$PROF/config.yaml"',
    'exit 0',
    '',
  ].join('\n'));
  fs.chmodSync(stub, 0o755);
  return {
    HOME: root,
    USER: 'gbtest',
    PATH: [binDir, path.dirname(process.execPath), '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
    GEARBOX_HERMES_BIN: stub,
    SHELL: '/bin/sh',
  };
}

function runInstallSh(env, args) {
  return spawnSync('bash', [path.join(REPO, 'scripts', 'install.sh'), ...args], {
    cwd: REPO, encoding: 'utf8', timeout: 240000,
    env, input: '\n', // the one prompt (Main Orchestrator name) → defaults to Scotty
  });
}

test('integration: ./scripts/install.sh --with-context on a fresh machine (sandbox HOME) — CE present, then re-run idempotent', { timeout: 300000 }, () => {
  const repoBefore = spawnSync('git', ['-C', REPO, 'status', '--porcelain'], { encoding: 'utf8' }).stdout;

  const root = tmpdir();
  makeCeFixture(path.join(root, '.context-engine')); // where a real machine has CE
  const env = installShEnv(root);

  const r = runInstallSh(env, ['--with-context', '--skip-registration-gate']);
  assert.equal(r.status, 0, `install.sh exit ${r.status}\nSTDOUT: ${(r.stdout || '').slice(-1200)}\nSTDERR: ${(r.stderr || '').slice(-500)}`);
  assert.match(r.stdout, /Context Engine/, 'the install talks about the CE link');
  assert.match(r.stdout, /CE MCP wired into \d+ fleet profile\(s\)/);

  for (const id of ['scotty', 'tribble', 'picard', 'default', 'worf', 'obrien', 'uhura', 'data', 'scotty-cto']) {
    const text = fs.readFileSync(path.join(root, '.hermes', 'profiles', id, 'config.yaml'), 'utf8');
    assert.match(text, /^ {2}context-engine:\s*$/m, `${id} wired by the real install script`);
    assert.match(text, /python3 .*\/\.context-engine\/mcp_server\.py/);
  }

  // re-run: everything reused + already-wired, config bytes identical, repo still untouched
  const snaps = {};
  for (const id of ['scotty', 'tribble']) snaps[id] = fs.readFileSync(path.join(root, '.hermes', 'profiles', id, 'config.yaml'), 'utf8');
  const r2 = runInstallSh(env, ['--with-context', '--skip-registration-gate']);
  assert.equal(r2.status, 0, `re-run exit ${r2.status}\nSTDOUT: ${(r2.stdout || '').slice(-800)}`);
  for (const [id, snap] of Object.entries(snaps)) {
    assert.strictEqual(fs.readFileSync(path.join(root, '.hermes', 'profiles', id, 'config.yaml'), 'utf8'), snap);
  }

  const repoAfter = spawnSync('git', ['-C', REPO, 'status', '--porcelain'], { encoding: 'utf8' }).stdout;
  assert.strictEqual(repoAfter, repoBefore, 'the repo is byte-untouched by install.sh (budget write is idempotent, team.json untouched)');
});

test('integration: ./scripts/install.sh --with-context with CE missing → install greens, offers the one-liner, clones nothing', { timeout: 300000 }, () => {
  const root = tmpdir();
  const env = installShEnv(root); // no ~/.context-engine at all

  const r = runInstallSh(env, ['--with-context', '--skip-registration-gate']);
  assert.equal(r.status, 0, `install.sh exit ${r.status}\nSTDOUT: ${(r.stdout || '').slice(-1200)}\nSTDERR: ${(r.stderr || '').slice(-500)}`);
  assert.match(r.stdout, /Context Engine not detected/);
  assert.match(r.stdout, new RegExp(`git clone ${CE_REPO_URL.replace(/\./g, '\\.').replace(/\//g, '\\/')}`), 'the exact one-liner is printed');
  assert.match(r.stdout, /You're live!/, 'the install still completes green');
  assert.ok(!fs.existsSync(path.join(root, 'context-engine')), 'no silent clone');
  assert.ok(!fs.existsSync(path.join(root, '.context-engine')), 'no phantom runtime dir');
  for (const id of ['scotty', 'tribble']) {
    const text = fs.readFileSync(path.join(root, '.hermes', 'profiles', id, 'config.yaml'), 'utf8');
    assert.doesNotMatch(text, /context-engine/, `${id} untouched — nothing was there to wire`);
  }
});
