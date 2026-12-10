'use strict';
/**
 * Context Engine linking — the --with-context step (t_e9a1169e).
 *
 * Middle path per Jerry/Scotty decision: separate repos, single onboarding
 * story. Gearbox never owns Context Engine — it detects it, links it, and
 * offers the one-liner when it is missing. Nothing here clones, installs,
 * or configures CE without explicit consent (interactive y/N; never in
 * --json/--yes/non-TTY runs, which only print the one-liner).
 *
 *   Detect   ~/.context-engine/mcp_server.py + config.yaml (both required —
 *            that is what "CE installed with its MCP bridge" means).
 *   Wire     Hermes (live profiles): a `context-engine` stdio MCP entry is
 *            merged into every fleet profile's config.yaml — idempotent
 *            text surgery, existing bytes preserved (no YAML re-serialization:
 *            hermes configs carry ${env:…} interpolations and a _config_version
 *            hermes itself manages). Other harnesses: the fleet pack gets an
 *            exact per-host wiring note (same commands/shapes hosts/*.md
 *            verified for gearbox itself) — staged hosts are never edited
 *            behind the user's back.
 *   Offer    CE missing → print the one-liner (clone heyjerrybecker/context-
 *            engine + python3 setup.py). With a TTY it asks and runs it on
 *            consent (setup.py's own prompts pass through). No TTY → printed
 *            only. Setup that exits non-zero, or a clone that leaves no
 *            detectable bridge (the CE repo does not ship mcp_server.py —
 *            it lives in the runtime dir), is reported loudly, never faked.
 *
 * Zero dependencies, Node >= 18 (fetch used only for a best-effort liveness
 * probe of the CE HTTP server at 127.0.0.1:8850 — informational, never gates).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const CE_REPO_URL = 'https://github.com/heyjerrybecker/context-engine.git';
const CE_REPO_DIR_NAME = 'context-engine'; // repo (source); runtime vault is ~/.context-engine
const CE_SERVER_URL = 'http://127.0.0.1:8850';
const SERVER_NAME = 'context-engine';

function defaultEngineDir() {
  return process.env.GEARBOX_CONTEXT_ENGINE_DIR
    || path.join(os.homedir(), '.context-engine');
}

function defaultRepoDir() {
  return process.env.GEARBOX_CONTEXT_REPO_DIR
    || path.join(os.homedir(), CE_REPO_DIR_NAME);
}

// ------------------------------------------------------------- detection ----
/**
 * Detect a properly installed Context Engine. Present ⇔ the runtime vault
 * carries BOTH the MCP bridge (mcp_server.py) and its config (config.yaml)
 * — exactly the shape ~/.context-engine has on a working machine.
 */
function detectContextEngine(options = {}) {
  const dir = options.engineDir || defaultEngineDir();
  const required = ['mcp_server.py', 'config.yaml'];
  const missing = required.filter((f) => !fs.existsSync(path.join(dir, f)));
  return { dir, required, missing, present: missing.length === 0 };
}

// ------------------------------------------------------------ one-liner -----
/**
 * The clone+setup one-liner. Degrades honestly when the repo is already
 * cloned (half-installed: vault missing, repo present) — no pointless
 * `git clone` into an existing directory.
 */
function cloneOneLiner(options = {}) {
  const repoDir = options.repoDir || defaultRepoDir();
  if (fs.existsSync(path.join(repoDir, 'setup.py'))) {
    return `cd ${repoDir} && python3 setup.py`;
  }
  return `git clone ${CE_REPO_URL} ${repoDir} && cd ${repoDir} && python3 setup.py`;
}

// ---------------------------------------------- hermes config text surgery --
/**
 * Merge a `context-engine` entry into a Hermes profile config.yaml text.
 * IDempotent: an existing entry is left exactly as-is (never rewritten,
 * never duplicated). Existing bytes are preserved verbatim — no YAML
 * re-serialization, because hermes config files carry ${env:…}
 * interpolations and a _config_version hermes itself rewrites.
 *
 * Returns { action: 'already', text } | { action: 'wired', text }
 *       | { action: 'skipped', reason } (unrecognized mcp_servers shape —
 *         we never guess at a config we do not understand).
 */
function wireHermesConfig(text, serverName, command) {
  const lines = text.split('\n');
  const headerIdx = lines.findIndex((l) => /^mcp_servers:\s*$/.test(l));

  if (headerIdx === -1) {
    // Any other `mcp_servers` spelling (inline value, nested shape) is a
    // shape we do not own — skip honestly rather than forking the key.
    if (lines.some((l) => /^mcp_servers\s*:/.test(l))) {
      return { action: 'skipped', reason: 'mcp_servers key present but not a plain section header — not guessing' };
    }
    const out = (text === '' || text.endsWith('\n')) ? text : `${text}\n`;
    return { action: 'wired', text: `${out}mcp_servers:\n  ${serverName}:\n    command: ${command}\n` };
  }

  // Section body: indented lines until the next column-0 key. Find the
  // entry indent (mirror it) and any existing entry for this server.
  const entryRe = /^(\s+)([A-Za-z0-9_.-]+):\s*$/;
  let indent = null;
  let has = false;
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const l = lines[i];
    if (l.trim() === '' || /^\s*#/.test(l)) continue;
    if (!/^\s/.test(l)) break; // next top-level key — section over
    if (new RegExp(`^\\s*${serverName}:\\s*(\\S|$)`).test(l)) { has = true; break; }
    const m = l.match(entryRe);
    if (m && indent === null) indent = m[1];
  }
  if (has) return { action: 'already', text };

  const pad = indent || '  ';
  lines.splice(headerIdx + 1, 0, `${pad}${serverName}:`, `${pad}  command: ${command}`);
  return { action: 'wired', text: lines.join('\n') };
}

// ------------------------------------------------------- host wiring notes --
/** The exact per-host wiring for the context-engine MCP server (mirrors the
 *  verified gearbox install story in hosts/*.md — same binaries, same flags,
 *  same config shapes; nothing here is invented). */
function hostWiring(harness, engineDir) {
  const cmd = `python3 ${path.join(engineDir, 'mcp_server.py')}`;
  const T = {
    'hermes': [
      'Hermes (staged): add to the profile config.yaml of every fleet bot —',
      'live Hermes installs apply this automatically, no manual step:',
      '',
      '```yaml',
      'mcp_servers:',
      `  context-engine:`,
      `    command: ${cmd}`,
      '```',
    ],
    'claude-code': [
      '```bash',
      `claude mcp add context-engine --scope user -- ${cmd}`,
      '```',
      'Rollback: `claude mcp remove context-engine --scope user`.',
    ],
    'codex': [
      '```bash',
      `codex mcp add context-engine -- ${cmd}`,
      '```',
      'Rollback: `codex mcp remove context-engine`. This also wires ChatGPT',
      'desktop Codex mode (shared ~/.codex/config.toml).',
    ],
    'chatgpt-desktop': [
      '```bash',
      `codex mcp add context-engine -- ${cmd}`,
      '```',
      'Shares ~/.codex/config.toml with Codex. GUI leg is a human checklist',
      '(hosts/chatgpt-desktop.md) — nothing is claimed until it runs there.',
    ],
    'opencode': [
      '```bash',
      `opencode mcp add context-engine --global -- ${cmd}`,
      '```',
      'Rollback: `opencode mcp remove context-engine --global`.',
    ],
    'goose': [
      'Add alongside the verified gearbox extension in ~/.config/goose/config.yaml',
      '(same schema the goose factory trace used for gearbox):',
      '',
      '```yaml',
      'extensions:',
      '  context-engine:',
      '    type: stdio',
      '    command: python3',
      `    args: ["${path.join(engineDir, 'mcp_server.py')}"]`,
      '    timeout: 60',
      '```',
      'Rollback: remove the context-engine extension block.',
    ],
    'pi': [
      'Pi has no native MCP client (hosts/pi.md — verified). The CE HTTP API',
      'stays reachable directly (default http://127.0.0.1:8850); there is no',
      'MCP wiring to add on this host. Honest limit, not a TODO.',
    ],
  };
  return T[harness]
    || [
      `No host-specific recipe for "${harness}" — add \`${cmd}\` as a stdio`,
      'MCP server in your host\'s MCP settings (see hosts/README.md,',
      '"Other hosts").',
    ];
}

/** The fleet-pack note written for staged (non-live) installs. */
function buildHostNote(harness, engineDir) {
  const lines = [
    '# Context Engine — wiring note (from Gearbox --with-context)',
    '',
    `Context Engine detected at \`${engineDir}\` (mcp_server.py + config.yaml).`,
    `This fleet pack is staged, not live-applied, so Gearbox wrote the exact`,
    `${harness} wiring here instead of editing your host config.`,
    'Gearbox links CE and never owns it — the repo lives at',
    `${CE_REPO_URL} (separate repos by decision).`,
    '',
    ...hostWiring(harness, engineDir),
    '',
  ];
  return lines.join('\n');
}

// ---------------------------------------------------------- server probe ----
/** Best-effort liveness probe of the CE HTTP server. ANY HTTP answer means
 *  up (a 404 from `/` still proves the listener exists). Never throws,
 *  never gates anything — informational detail only. localhost only. */
async function probeServer(url, timeoutMs = 1500) {
  if (typeof fetch !== 'function') return undefined;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    await fetch(url, { signal: ac.signal });
    return true;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ----------------------------------------------------------- the driver -----
/**
 * One --with-context pass. Order of operations (all honest, all idempotent):
 *   1. detect — present? go to 3.
 *   2. missing → compose the one-liner; ask (interactive only) + run on
 *      consent via the injectable runner; re-detect. Still missing → report
 *      exactly what happened (clone failed / bridge absent), never fake it.
 *   3. wire — hermes live: merge `context-engine` into every fleet profile
 *      config.yaml; anything else: write the exact host note into the pack.
 *   4. probe the CE server (informational).
 *
 * options: { harness, applyProfiles, manifest, fleetRoot, engineDir,
 *            repoDir, interactive, ask, runner, serverUrl, probe }
 * ask:    async (questionText) => answer-string (only called when interactive)
 * runner: async (oneLiner) => { status }  (default: bash -lc, stdio inherited
 *         so CE's own setup prompts pass through)
 */
async function wireContextEngine(options = {}) {
  const o = {
    harness: options.harness || 'hermes',
    applyProfiles: Boolean(options.applyProfiles),
    manifest: options.manifest,
    fleetRoot: options.fleetRoot,
    engineDir: options.engineDir || defaultEngineDir(),
    repoDir: options.repoDir || defaultRepoDir(),
    interactive: Boolean(options.interactive),
    ask: options.ask,
    consent: options.consent, // test/automation injection: skips the ask
    runner: options.runner,
    serverUrl: options.serverUrl || CE_SERVER_URL,
    probe: options.probe !== false,
  };
  const result = {
    requested: true,
    engineDir: o.engineDir,
    present: null,
    action: null,
    oneLiner: null,
    profiles: [],
    notesFile: null,
    serverUp: undefined,
    cloneExit: null,
  };

  let det = detectContextEngine({ engineDir: o.engineDir });
  result.present = det.present;
  result.missing = det.missing;

  // 1-2 ── not installed: offer (and, with consent, run) the one-liner -------
  if (!det.present) {
    result.oneLiner = cloneOneLiner({ repoDir: o.repoDir });
    let consent = Boolean(o.consent);
    if (!consent && o.interactive && typeof o.ask === 'function') {
      const answer = String(await o.ask(`Context Engine not detected — clone and set it up now? [y/N] (one-liner: ${result.oneLiner}) > `) || '');
      consent = /^y(es)?$/i.test(answer.trim());
    }
    if (!consent) {
      result.action = 'offered';
      return result;
    }
    result.action = 'cloned';
    let r;
    if (typeof o.runner === 'function') {
      r = await o.runner(result.oneLiner);
    } else {
      r = spawnSync('bash', ['-lc', result.oneLiner], { stdio: 'inherit' });
    }
    result.cloneExit = r && typeof r.status === 'number' ? r.status : null;
    det = detectContextEngine({ engineDir: o.engineDir });
    result.present = det.present;
    result.missing = det.missing;
    if (!det.present) {
      // Honest fork: either the clone/setup failed, or it ran cleanly but the
      // runtime vault still has no MCP bridge (mcp_server.py is a runtime-dir
      // file; the CE repo does not currently ship it). Never claim a wiring.
      result.action = result.cloneExit === 0 || result.cloneExit === null
        ? 'clone-ran-bridge-missing'
        : 'clone-failed';
      result.missing = det.missing;
      return result;
    }
  }

  // 3 ── installed: wire ------------------------------------------------------
  result.action = 'wired';
  if (o.harness === 'hermes' && o.applyProfiles) {
    const agents = (o.manifest && o.manifest.agents) || [];
    const command = `python3 ${path.join(o.engineDir, 'mcp_server.py')}`;
    for (const a of agents) {
      const configPath = path.join(a.target, 'config.yaml');
      let text;
      try {
        text = fs.readFileSync(configPath, 'utf8');
      } catch (e) {
        result.profiles.push({
          id: a.id,
          target: a.target,
          action: 'skipped',
          reason: a.action === 'create-failed'
            ? `profile create failed earlier — nothing to wire (${(a.error || '').slice(0, 80)})`
            : 'no config.yaml in the profile dir (hermes profile create did not produce one)',
        });
        continue;
      }
      try {
        const w = wireHermesConfig(text, SERVER_NAME, command);
        if (w.action === 'wired') fs.writeFileSync(configPath, w.text, 'utf8');
        result.profiles.push({ id: a.id, target: a.target, action: w.action, ...(w.reason ? { reason: w.reason } : {}) });
      } catch (e) {
        result.profiles.push({ id: a.id, target: a.target, action: 'skipped', reason: String(e.message).slice(0, 120) });
      }
    }
  } else {
    // staged (or fleet-root) install: the pack carries the exact wiring
    const noteFile = o.fleetRoot ? path.join(o.fleetRoot, 'context-engine.md') : null;
    if (noteFile) {
      fs.mkdirSync(path.dirname(noteFile), { recursive: true });
      fs.writeFileSync(noteFile, buildHostNote(o.harness, o.engineDir), 'utf8');
      result.notesFile = noteFile;
    }
  }

  // 4 ── liveness (informational only) --------------------------------------
  if (o.probe) result.serverUp = await probeServer(o.serverUrl);
  return result;
}

/** counts helper for steps/self-test/reporting */
function contextCounts(result) {
  const c = { wired: 0, already: 0, skipped: 0 };
  for (const p of result.profiles || []) {
    if (p.action === 'wired') c.wired += 1;
    else if (p.action === 'already') c.already += 1;
    else c.skipped += 1;
  }
  return c;
}

module.exports = {
  CE_REPO_URL,
  CE_SERVER_URL,
  SERVER_NAME,
  detectContextEngine,
  cloneOneLiner,
  wireHermesConfig,
  buildHostNote,
  hostWiring,
  probeServer,
  wireContextEngine,
  contextCounts,
};
