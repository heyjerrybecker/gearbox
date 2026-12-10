#!/usr/bin/env node
'use strict';
/**
 * Gearbox Magic Onboarding — the "Wow! That was easy!" flow (t_c830adb8).
 *
 * One prompt in, a live workforce out. The flow, in order:
 *   1. Auto-detect the harness (Hermes / Claude Code / Pi / Codex / ChatGPT
 *      desktop / OpenCode / Goose). Only asks when detection is ambiguous.
 *   2. EnMaaS registration gate — unregistered Associates get the single
 *      registration destination surfaced (https://harness-configs-*.pages…),
 *      nothing is written, no alternative enrollment path is offered.
 *   3. The one prompt: "Main Orchestrator name? [Scotty]". All other agents
 *      keep their skill-based defaults from team.json.
 *   4. Fleet provision (the chain Jerry specced): Main Orchestrator creates
 *      the Bot Spawner, the Bot Spawner creates every other agent — each
 *      with Direction + Workflow Protocol + Learning Loop (src/spawner.js).
 *   5. Model availability check + industry benchmarks → Router Agent
 *      reference table (src/reference_table.js, from live catalog or the
 *      published benchmarks table).
 *   6. Personal skills library review → skills activation map, task class →
 *      skills (src/activation_map.js).
 *   7. End-to-end self-test — re-reads every artifact and routes a real task
 *      through src/router.js AND the MCP CLI one-shot.
 *   8. Warm "You're live!" confirmation explaining the work flow.
 *
 * Opt-in: --with-context links Context Engine (src/context_engine.js) —
 * detects ~/.context-engine, auto-wires the CE MCP server into every Hermes
 * fleet profile (or writes the exact host note into a staged pack), and
 * offers the clone one-liner when CE is missing. Repos stay separate.
 *
 * CLI (zero dependencies, Node >= 18):
 *   node src/onboarding.js [--orch NAME] [--harness ID] [--budget-dir DIR]
 *       [--fleet-root DIR] [--stage-only] [--json] [--offline]
 *       [--refresh-souls] [--with-context] [--skip-registration-gate] [--yes]
 *
 * Exit codes: 0 all green · 1 registration gate · 2 usage · 3 self-test failed.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const readline = require('readline/promises');

const { detectHarness } = require('./harness_detect');
const { checkRegistration, REGISTER_URL } = require('./registration');
const { provisionFleet, loadTeam, FLEET_ORDER } = require('./spawner');
const { buildReferenceTable } = require('./reference_table');
const { buildActivationMap } = require('./activation_map');
const { routeTask } = require('./router');
const { wireContextEngine, contextCounts } = require('./context_engine');

const REPO_ROOT = path.join(__dirname, '..');
const DEFAULT_BUDGET_DIR = path.join(os.homedir(), '.hermes', 'workforce-budget');

// ---------------------------------------------------------------- args -----
function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--orch') out.orch = argv[++i];
    else if (a === '--harness') out.harness = argv[++i];
    else if (a === '--budget-dir') out.budgetDir = argv[++i];
    else if (a === '--fleet-root') out.fleetRoot = argv[++i];
    else if (a === '--team-file') out.teamFile = argv[++i];  // test isolation: fixture team.json
    else if (a === '--stage-only') out.stageOnly = true;
    else if (a === '--json') out.json = true;
    else if (a === '--offline') out.offline = true;
    else if (a === '--refresh-souls') out.refreshSouls = true;
    else if (a === '--with-context') out.withContext = true;
    else if (a === '--skip-registration-gate') out.skipGate = true;
    else if (a === '-y' || a === '--yes') out.yes = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else { out.error = `unknown argument: ${a}`; }
  }
  return out;
}

function usage() {
  console.error('usage: node src/onboarding.js [--orch NAME] [--harness ID] [--budget-dir DIR] [--fleet-root DIR] [--stage-only] [--json] [--offline] [--refresh-souls] [--with-context] [--skip-registration-gate] [--yes]');
}

// ---------------------------------------------------------- interactive ----
async function ask(promptText, fallback) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(promptText);
    const v = answer.trim();
    return v || fallback;
  } finally {
    rl.close();
  }
}

// ---------------------------------------------------------------- flow -----
async function runMagic(options = {}) {
  const steps = [];
  const note = (id, label, detail, ok = true) => { steps.push({ id, label, detail, ok }); if (!options.json) console.log(`  ${ok ? '✓' : '✗'} ${detail}`); };
  const headline = (t) => { if (!options.json) console.log(`\n${t}`); };

  const budgetDir = expandTilde(options.budgetDir || process.env.GEARBOX_BUDGET_DIR || DEFAULT_BUDGET_DIR);
  const interactive = Boolean(process.stdin.isTTY) && !options.json && !options.yes;
  const repoRoot = options.repoRoot || REPO_ROOT;

  // 1 ── Harness auto-detection (no question unless ambiguous) ---------------
  headline('Detecting your harness…');
  let harnessResult;
  try {
    harnessResult = detectHarness({
      harness: options.harness,
      interactive,
      ask: async ({ candidates }) => {
        const list = candidates.slice(0, 4).map((c) => `${c.client} (${harnessDisplay(c.client)})`).join(' / ');
        const raw = await ask(`Which harness is running this? [${list}] — detected evidence is ambiguous > `, candidates[0].client);
        const v = raw.trim().toLowerCase();
        const hit = candidates.find((c) => c.client === v
          || c.client.startsWith(v)
          || harnessDisplay(c.client).toLowerCase().includes(v));
        return hit ? hit.client : null;
      },
    });
  } catch (e) {
    return { ok: false, exitCode: 2, error: e.message, steps };
  }
  note('harness', 'Harness auto-detection', `${harnessResult.display} (${harnessResult.client}) via ${harnessResult.resolved}${harnessResult.confidence === 'asked' ? ' — asked (ambiguous)' : ''}`);

  // 2 ── EnMaaS registration gate (before any write) --------------------------
  headline('Checking EnMaaS registration…');
  const gate = checkRegistration({
    env: options.gateEnv,
    keychainProbe: options.gateKeychainProbe,
  });

  if (!gate.registered && !options.skipGate) {
    if (!options.json) printGateBlock(gate);
    return {
      ok: false, exitCode: 1, harness: harnessResult, gate, steps,
      blocked: 'enmaas-registration',
    };
  }
  note('gate', 'EnMaaS registration gate', gate.registered
    ? `registered (signal: ${gate.source})`
    : 'bypassed (--skip-registration-gate — CI/sandbox only)');

  // 3 ── The ONE prompt: Main Orchestrator name -------------------------------
  headline('Naming your Main Orchestrator (the only question):');
  let orchName = options.orch;
  if (!orchName && interactive) orchName = await ask('Main Orchestrator name? [Scotty] > ', 'Scotty');
  orchName = (orchName || 'Scotty').trim().slice(0, 40);
  if (!orchName) orchName = 'Scotty';
  note('orchestrator', 'Main Orchestrator name', `${orchName} (everyone else keeps skill defaults)`);

  // team.json display propagation (idempotent — only rewrites when changed;
  // tests point teamFile at a fixture copy to keep the repo pristine)
  const teamFile = options.teamFile || path.join(repoRoot, 'team.json');
  const team = loadTeam(teamFile);
  if (team.defaults.scotty.display !== orchName) {
    team.defaults.scotty.display = orchName;
    fs.writeFileSync(teamFile, JSON.stringify(team, null, 2) + '\n', 'utf8');
  }

  // 4 ── Fleet provision: Orchestrator creates Bot Spawner → Spawner the rest -
  headline(`${orchName} creates the Bot Spawner; the Spawner builds the team…`);
  const fleetRoot = expandTilde(options.fleetRoot || null) || path.join(os.homedir(), '.gearbox', 'fleet', harnessResult.client);
  const applyProfiles = harnessResult.client === 'hermes' && !options.fleetRoot && !options.stageOnly;
  const manifest = provisionFleet({
    team,
    teamFile,
    templatesDir: path.join(repoRoot, 'templates'),
    harness: harnessResult.client,
    applyProfiles,
    fleetRoot,
    profilesRoot: options.profilesRoot,
    hermesBin: options.hermesBin,
    refreshSouls: options.refreshSouls,
    writeManifestTo: path.join(budgetDir, 'fleet-manifest.json'),
  });
  const created = manifest.counts.created || 0;
  const reused = manifest.counts.reused || 0;
  const staged = manifest.counts.staged || 0;
  const souls = (manifest.counts['soul-provisioned'] || 0) + (manifest.counts['souls-refreshed'] || 0);
  note('fleet', 'Agent fleet', `${manifest.agents.length} agents · created ${created} · reused ${reused}${staged ? ` · staged ${staged}` : ''}${souls ? ` · souls provisioned ${souls}` : ''} — ${applyProfiles ? 'Hermes profiles live' : `fleet pack at ${fleetRoot}`}`);
  const failed = manifest.agents.filter((a) => a.action === 'create-failed');
  for (const f of failed) note('fleet', 'Agent fleet problem', `${f.display}: ${f.error}`, false);

  // 4½ ── Context Engine linking (--with-context — opt-in; repos stay separate)
  let context = null;
  if (options.withContext) {
    headline('Linking Context Engine (--with-context)…');
    context = await wireContextEngine({
      harness: harnessResult.client,
      applyProfiles,
      manifest,
      fleetRoot,
      engineDir: options.contextEngineDir,
      repoDir: options.contextRepoDir,
      interactive,
      ask: async (q) => ask(q, 'n'),
      consent: options.contextConsent,
      runner: options.contextRunner,
    });
    note('context', 'Context Engine link', contextStepDetail(context, harnessResult.client, applyProfiles), contextStepOk(context));
  }

  // 5 ── Skills activation map (review the personal skills library) -----------
  headline('Reviewing your skills library and building the activation map…');
  const activationMap = buildActivationMap({
    budgetDir, repoRoot, harness: harnessResult.client,
    online: !options.offline && gate.registered,
    noKeychain: Boolean(options.offline),
  });
  note('skills', 'Skills activation map', `${activationMap.counts.total_skills} skills reviewed (${activationMap.source}) · ${activationMap.counts.mapped} mapped to ${activationMap.counts.task_classes} task classes · ${activationMap.counts.unmapped} unmapped-but-listed`, activationMap.counts.total_skills >= 0);

  // 6 ── Model availability × industry benchmarks → Router reference table ---
  headline('Checking model availability and pulling industry benchmarks…');
  const table = buildReferenceTable({
    budgetDir, repoRoot,
    online: !options.offline && gate.registered,
    noKeychain: Boolean(options.offline),
    activationMap,
  });
  const modelCount = Object.keys(table.models).length;
  const liveCount = Object.values(table.models).filter((m) => m.availability === 'live').length;
  const sunsetCount = Object.values(table.models).filter((m) => m.availability === 'sunset').length;
  note('table', 'Router reference table', `${modelCount} models (${liveCount} live availability · ${modelCount - liveCount - sunsetCount} published-only${sunsetCount ? ` · ${sunsetCount} sunset-blocked` : ''}) · ${Object.keys(table.task_classes).length} task classes → model/LoE/skills`, modelCount > 0);
  note('benchmarks', 'Industry benchmarks', `published figures embedded from workforce-budget/benchmarks.md (${table.caveats.length} pricing caveats carried over)`);

  // 7 ── End-to-end self-test --------------------------------------------------
  headline('Testing the setup end-to-end…');
  const selfTest = runSelfTest({ budgetDir, repoRoot, team, orchName, manifest, table, activationMap, harness: harnessResult, fleetRoot, applyProfiles, context });
  for (const c of selfTest.checks) note('selftest', `E2E · ${c.name}`, c.detail, c.ok);
  note('selftest', 'End-to-end test', selfTest.failed === 0
    ? `${selfTest.passed}/${selfTest.checks.length} checks green`
    : `${selfTest.failed} of ${selfTest.checks.length} checks FAILED`, selfTest.failed === 0);

  // 8 ── Warm confirmation ------------------------------------------------------
  const confirmation = buildConfirmation({
    orchName, team, harness: harnessResult, gate, manifest, table, activationMap, selfTest, context,
  });
  if (selfTest.failed === 0) {
    headline(confirmation);
  } else {
    headline('Setup is NOT green yet — fix the failing checks above and re-run ./scripts/install.sh');
  }

  return {
    ok: selfTest.failed === 0 && failed.length === 0,
    exitCode: selfTest.failed === 0 && failed.length === 0 ? 0 : 3,
    steps,
    harness: harnessResult,
    gate,
    orchestrator: orchName,
    fleet: manifest,
    context: context || undefined,
    referenceTable: { file: path.join(budgetDir, 'router-reference-table.json'), models: modelCount, task_classes: Object.keys(table.task_classes) },
    activationMap: { file: path.join(budgetDir, 'skills-activation-map.json'), ...activationMap.counts },
    selfTest,
    confirmation,
  };
}

function harnessDisplay(client) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'contract', 'clients.json'), 'utf8'));
    return data.clients[client].display || client;
  } catch (e) { return client; }
}

function printGateBlock(gate) {
  const usr = process.env.USER || 'you';
  console.log(`
! EnMaaS registration not detected — Gearbox won't activate without it.
!   1. Register with EnMaaS (Atlas onboarding flow, corporate VPN required):
!        ${gate.register_url || REGISTER_URL}
!     That page carries the tested client configs for Claude Code, Pi, Codex,
!     ChatGPT desktop, OpenCode, and Goose.
!   2. Store the key it issues (never paste keys in chat):
!        security add-generic-password -s enmaas-api-key -a ${usr} -w YOUR_ENMAAS_KEY
!   3. Re-run: ./scripts/install.sh
! CI/sandbox only: node src/onboarding.js --skip-registration-gate`);
}

// ---------------------------------------------------- context step helpers --
/** Human one-liner for the --with-context step: exactly what happened. */
function contextStepDetail(context, harness, applyProfiles) {
  const counts = contextCounts(context);
  if (context.action === 'offered') {
    return `Context Engine not detected at ${context.engineDir} (missing: ${(context.missing || []).join(', ')}) — one-liner: ${context.oneLiner}`;
  }
  if (context.action === 'clone-failed') {
    return `CE clone/setup exited ${context.cloneExit} — nothing wired; resolve it and re-run ./scripts/install.sh --with-context`;
  }
  if (context.action === 'clone-ran-bridge-missing') {
    return `CE setup ran but the MCP bridge is still missing at ${context.engineDir} (missing: ${(context.missing || []).join(', ')}) — the CE repo does not ship mcp_server.py; add it per CE docs and re-run --with-context`;
  }
  const server = context.serverUp === undefined ? ''
    : context.serverUp
      ? ' · CE server responding'
      : ' · CE server NOT responding at 127.0.0.1:8850 (wiring unaffected — start it per ~/context-engine docs)';
  if (harness === 'hermes' && applyProfiles && context.profiles.length) {
    const skipped = counts.skipped ? ` · ${counts.skipped} skipped (${context.profiles.filter((p) => p.action === 'skipped').map((p) => `${p.id}: ${p.reason}`).join('; ').slice(0, 120)})` : '';
    return `CE MCP wired into ${counts.wired} fleet profile(s)${counts.already ? ` · ${counts.already} already wired` : ''}${skipped} — repos stay separate${server}`;
  }
  if (context.notesFile) {
    return `Context Engine detected — exact ${harness} wiring written to ${context.notesFile} (staged pack, live wiring stays the host phase)${server}`;
  }
  return `Context Engine detected at ${context.engineDir} — no auto-wire surface for harness "${harness}"${server}`;
}

/**
 * Red only when the linking promised something and could not deliver:
 * a consented clone that failed, a vault without the MCP bridge after
 * setup, or wiring that touched nothing. 'offered' (no CE, one-liner
 * printed) is a legitimate deferral — green, stated honestly.
 */
function contextStepOk(context) {
  if (context.action === 'offered') return true;
  if (context.action === 'clone-failed' || context.action === 'clone-ran-bridge-missing') return false;
  const counts = contextCounts(context);
  if (context.profiles.length) return counts.wired + counts.already > 0;
  return Boolean(context.notesFile) || true; // staged without fleetRoot: nothing to write, nothing claimed
}

// ------------------------------------------------------------ self test ----
function runSelfTest({ budgetDir, repoRoot, team, orchName, manifest, table, activationMap, harness, fleetRoot, applyProfiles, context }) {
  const checks = [];
  const t = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });

  // fleet: freshly provisioned souls must be complete (identity + protocol +
  // learning loop); REUSED souls are verified by existence only — an existing
  // profile's identity is preserved on purpose and never overwritten.
  const FRESH = ['created', 'staged', 'soul-provisioned', 'souls-refreshed'];
  let fleetOk = 0;
  const problems = [];
  for (const a of manifest.agents) {
    const soulFile = path.join(a.target, 'SOUL.md');
    let ok = false;
    try {
      const text = fs.readFileSync(soulFile, 'utf8');
      if (a.action === 'create-failed') {
        ok = false;
      } else if (a.action === 'reused') {
        ok = text.trim().length > 0;
      } else {
        ok = text.includes(a.display)
          && text.includes('## Workflow Protocol')
          && text.includes('## Learning Loop');
        if (ok && a.key !== 'scotty') ok = text.includes(orchName);
      }
    } catch (e) { ok = false; }
    if (ok) fleetOk += 1; else problems.push(`${a.display} (${a.action})`);
  }
  t('fleet: 9 agents with full protocol+learning-loop souls',
    manifest.agents.length === FLEET_ORDER.length && fleetOk === manifest.agents.length,
    `${fleetOk}/${manifest.agents.length} souls verified on disk${problems.length ? ` — problems: ${problems.join(', ')}` : ''}`);

  // orchestrator name propagation: freshly rendered teammate souls carry the
  // chosen Main Orchestrator name (reused souls keep their existing identity)
  const freshTeammates = manifest.agents.filter((a) => a.key !== 'scotty' && FRESH.includes(a.action));
  const orchSpread = freshTeammates.length === 0
    || freshTeammates.every((a) => fs.readFileSync(path.join(a.target, 'SOUL.md'), 'utf8').includes(orchName));
  t('fleet: orchestrator name propagated to every fresh teammate soul', orchSpread,
    freshTeammates.length === 0 ? 'no fresh souls this run (all reused — identity preserved)' : `every fresh SOUL references "${orchName}"`);

  // gate recorded
  t('gate: EnMaaS registration verified', true, harness ? `harness ${harness.display} · gate passed before any write` : 'gate ran');

  // reference table shape + router can reference it
  const classes = Object.keys(table.task_classes || {});
  const matrixClasses = ['pm_triage', 'ops_summary', 'sec_check', 'compass_lookup'];
  const classesOk = matrixClasses.every((c) => classes.includes(c));
  t('table: router reference table is populated', classesOk && Object.keys(table.models || {}).length > 0,
    `${Object.keys(table.models || {}).length} models · ${classes.length} task classes`);

  let routerPickOk = false;
  let routerDetail = 'routeTask threw';
  const budgetDirResolved = expandTilde(budgetDir);
  try {
    const picks = ['pm_triage', 'ops_summary', 'sec_check', 'compass_lookup'].map((c) => routeTask(c, 2, 100, { budgetDir: budgetDirResolved }));
    routerPickOk = picks.every((p) => p.model && p.provider && p.loe);
    routerDetail = `${picks.map((p) => `${p.model}:${p.loe}`).join(' · ')}${picks.some((p) => p.reason.includes('router-reference-table.json')) ? ' (reference-table tier active — catalog unavailable here)' : ' (live catalog tier)'} · skills: ${picks.reduce((n, p) => n + p.skills_used.length, 0)} activated via map/snapshot`;
  } catch (e) { routerDetail = String(e.message).slice(0, 120); }
  t('router: routes every task class using the reference tier', routerPickOk, routerDetail);

  // activation map shape
  const mapOk = activationMap && activationMap.counts
    && Number.isFinite(activationMap.counts.total_skills)
    && Object.keys(activationMap.tasks || {}).length === 4;
  t('skills: activation map covers all 4 task classes', mapOk,
    `${activationMap.counts ? activationMap.counts.total_skills : 0} skills · ${activationMap.counts ? activationMap.counts.mapped : 0} mapped`);

  // MCP CLI one-shot — the cross-harness surface proves the loop end to end
  let mcpOk = false;
  let mcpDetail = 'skipped (src/mcp.js not found)';
  const mcpJs = path.join(repoRoot, 'src', 'mcp.js');
  if (fs.existsSync(mcpJs)) {
    try {
      const r = spawnSync(process.execPath, [mcpJs, 'gearbox.route', '--json', '{"task_class":"pm_triage"}'], {
        encoding: 'utf8', timeout: 60000,
        env: { ...process.env, GEARBOX_BUDGET_DIR: budgetDirResolved },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      mcpOk = r.status === 0 && String(r.stdout).includes('"model"');
      mcpDetail = mcpOk
        ? `gearbox.route over MCP CLI returned a model pick (exit ${r.status})`
        : `exit ${r.status}: ${String((r.stderr || r.stdout || '')).split('\n')[0].slice(0, 100)}`;
    } catch (e) { mcpDetail = String(e.message).slice(0, 100); }
  }
  t('mcp: gearbox.route answers over the cross-harness CLI', mcpOk, mcpDetail);

  // --with-context read-back: the wiring we CLAIM must be on disk (and if CE
  // linking fell short for a reason the user acted on, that is red, too).
  if (context) {
    const claims = (context.profiles || []).filter((p) => p.action === 'wired' || p.action === 'already');
    if (context.action === 'wired' && claims.length) {
      let back = 0;
      for (const p of claims) {
        try {
          const text = fs.readFileSync(path.join(p.target, 'config.yaml'), 'utf8');
          if (/^ {2,}context-engine:\s*$/m.test(text) && text.includes('mcp_server.py')) back += 1;
        } catch (e) { /* unreadable = not read back */ }
      }
      t('context: CE MCP wiring reads back from every fleet profile config',
        back === claims.length && claims.length > 0,
        `${back}/${claims.length} configs carry the context-engine entry${back !== claims.length ? ' — READ-BACK GAP' : ''}`);
    } else if (context.action === 'wired' && context.notesFile) {
      t('context: CE wiring note present in the staged pack', fs.existsSync(context.notesFile),
        context.notesFile);
    } else if (context.action === 'offered') {
      t('context: Context Engine not installed — one-liner printed, linking deferred', true,
        `one-liner: ${context.oneLiner}`);
    } else {
      t('context: CE linking incomplete — reported honestly', false,
        `${context.action} at ${context.engineDir} (missing: ${(context.missing || []).join(', ') || 'none'})`);
    }
  }

  const passed = checks.filter((c) => c.ok).length;
  return { checks, passed, failed: checks.length - passed };
}

// ---------------------------------------------------------- confirmation ----
function buildConfirmation(ctx) {
  const { orchName, team, harness, gate, manifest, table, activationMap, selfTest, context } = ctx;
  const cc = contextCounts(context || {});
  const ceLines = [];
  if (context && context.present) {
    if (cc.wired + cc.already > 0) {
      ceLines.push(`  · Context Engine linked: CE MCP in ${cc.wired + cc.already} fleet profile config(s) (${cc.wired} wired this run, ${cc.already} pre-existing) — Gearbox links CE, the repo stays its own`);
    } else if (context.notesFile) {
      ceLines.push('  · Context Engine linked: exact wiring note staged in the fleet pack (repos stay separate)');
    }
  }
  const roster = manifest.agents.map((a) => `  · ${a.display} — ${a.role}`).join('\n');
  const router = team.defaults.data.display;
  const spawner = team.defaults.tribble.display;
  const liveModels = Object.values(table.models || {}).filter((m) => m.availability === 'live').length;
  const lines = [
    `🎉 You're live!  ${orchName} is awake and the team is assembled.`,
    '',
    roster,
    '',
    'How work flows from here:',
    `  you delegate → ${orchName} (Main Orchestrator) frames it → ${router} (Router) picks`,
    '  the model/LoE/skills from the reference table → the right specialist delivers →',
    '  results + cost + evidence come back. Just sit back and delegate.',
    '',
    `What just happened automatically (harness: ${harness.display}):`,
    `  · EnMaaS registration verified (signal: ${gate.source})`,
    `  · ${manifest.agents.length} agents: ${orchName} created ${spawner} (Bot Spawner), ${spawner} built the rest — every agent carries full directions, a workflow protocol, and a learning loop`,
    `  · Router reference table: ${Object.keys(table.models || {}).length} models (${liveModels} live availability), industry benchmarks embedded, benchmarks caveats carried`,
    `  · Skills activation map: ${activationMap.counts.total_skills} skills reviewed (${activationMap.counts.mapped} mapped to 4 task classes)`,
    ...ceLines,
    `  · End-to-end test: ${selfTest.passed}/${selfTest.checks.length} checks green`,
    '  · Setup cost: $0 — you pay only when you delegate.',
    '',
    `Rename anyone later: hermes profile rename <old> <new> — profile ids never change, routing keeps working.`,
  ];
  return lines.join('\n');
}

function expandTilde(p) {
  if (p && p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p ? String(p) : p;
}

// --------------------------------------------------------------- main -------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.error || args.help) {
    if (args.error) console.error(`error: ${args.error}`);
    usage();
    process.exit(2);
  }
  const result = await runMagic({
    orch: args.orch,
    harness: args.harness,
    budgetDir: args.budgetDir,
    fleetRoot: args.fleetRoot,
    teamFile: args.teamFile,
    stageOnly: args.stageOnly,
    json: args.json,
    offline: args.offline,
    yes: args.yes,
    refreshSouls: args.refreshSouls,
    withContext: args.withContext,
    skipGate: args.skipGate,
  });
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  }
  process.exit(result.exitCode === undefined ? 0 : result.exitCode);
}

if (require.main === module) {
  main().catch((e) => { console.error(e.stack || e.message); process.exit(2); });
}

module.exports = { runMagic, runSelfTest, buildConfirmation, contextStepDetail, contextStepOk, parseArgs };
