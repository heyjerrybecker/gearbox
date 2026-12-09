'use strict';
/**
 * Harness auto-detection for the Magic Onboarding (t_c830adb8).
 *
 * Answers ONE question without asking it: "which harness is running me?"
 * Detection is evidence-scored and honest:
 *
 *   - Env markers (strong, +3): inherited environment variable NAMES, matched
 *     per family (HERMES_*, CLAUDECODE / CLAUDE_CODE_*, CODEX_*, OPENCODE_*,
 *     GOOSE_*). We record marker names only — values are never read, because
 *     env vars can carry secrets (keys, tokens).
 *   - Ancestor process walk (+2): the ppid chain binary names (hermes,
 *     claude, codex, opencode, goose, ChatGPT…).
 *   - A harness with no reliable marker (pi, chatgpt-desktop) is NEVER
 *     auto-picked — it surfaces through the fallback question only. No vibes.
 *
 * Resolution: unique top score >= 2  => auto (confidence: env|process).
 * Tie, all-zero, or marker conflict => ambiguous => interactive fallback
 * question (the only allowed second question, per Jerry's spec "no question
 * unless ambiguous"). In non-interactive mode (--yes / no TTY) the ambiguity
 * is resolved by preference order (hermes first if its install exists) and
 * flagged resolved:'defaulted' — never silently guessed as fact.
 *
 * Output client ids are exactly the harness ids in contract/clients.json.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

// env marker prefixes/values per client id (strong signals). NAME-matching only.
const ENV_MARKERS = Object.freeze({
  hermes: [/^HERMES_/],
  'claude-code': [/^CLAUDECODE$/, /^CLAUDECODE_/, /^CLAUDE_CODE_/],
  codex: [/^CODEX_/],
  opencode: [/^OPENCODE_/],
  goose: [/^GOOSE_/],
});

// ancestor binary names per client id (weaker signals)
const PROCESS_MARKERS = Object.freeze({
  hermes: ['hermes'],
  'claude-code': ['claude'],
  codex: ['codex'],
  opencode: ['opencode'],
  goose: ['goose'],
  'chatgpt-desktop': ['chatgpt'],
  pi: ['pi'], // never auto-picked on this weak+generic signal alone
});

// Harnesses that can never be auto-detected (no trustworthy marker).
const ASK_ONLY = Object.freeze(['pi', 'chatgpt-desktop']);

const MAX_ANCESTORS = 12;

/** Marker names present in env for each family — names only, never values. */
function envSignals() {
  const found = {};
  for (const [client, patterns] of Object.entries(ENV_MARKERS)) {
    const hits = [];
    for (const name of Object.keys(process.env)) {
      if (patterns.some((re) => re.test(name))) hits.push(name);
      if (hits.length >= 5) break; // evidence, not an inventory
    }
    if (hits.length) found[client] = hits;
  }
  return found;
}

/** Ancestor ppid chain binary names (macOS ps). Never throws. */
function ancestorProcesses() {
  const out = [];
  try {
    let pid = process.pid;
    for (let i = 0; i < MAX_ANCESTORS; i += 1) {
      const r = spawnSync('ps', ['-o', 'ppid=,comm=', '-p', String(pid)], {
        encoding: 'utf8', timeout: 3000,
      });
      if (r.status !== 0 || !r.stdout) break;
      const line = r.stdout.trim().split('\n')[0] || '';
      const m = line.trim().match(/^(\d+)\s+(.*)$/);
      if (!m) break;
      const comm = path.basename(m[2].trim());
      if (comm && comm !== 'ps') out.push(comm);
      const ppid = Number(m[1]);
      if (!Number.isFinite(ppid) || ppid <= 1 || ppid === pid) break;
      pid = ppid;
    }
  } catch (e) { /* detection degrades to env-only */ }
  return out;
}

/** Score all candidate clients from both signal families. */
function scoreClients(clientsFile, walkProcesses = true) {
  let known = ['hermes', 'claude-code', 'codex', 'chatgpt-desktop', 'pi', 'opencode', 'goose'];
  try {
    const clients = JSON.parse(fs.readFileSync(clientsFile, 'utf8')).clients || {};
    const ids = Object.keys(clients).filter((c) => c !== 'brid');
    if (ids.length) known = ids;
  } catch (e) { /* fall back to the static known list */ }

  const env = envSignals();
  const procs = walkProcesses ? ancestorProcesses() : [];
  const scores = {};
  const signals = {};
  for (const client of known) {
    scores[client] = 0;
    signals[client] = {};
    if (env[client] && !ASK_ONLY.includes(client)) {
      scores[client] += 3;
      signals[client].envMarkers = env[client];
    }
  }
  for (const proc of procs) {
    const lower = String(proc).toLowerCase();
    for (const [client, names] of Object.entries(PROCESS_MARKERS)) {
      if (names.includes(lower) && !ASK_ONLY.includes(client)) {
        scores[client] += 2;
        (signals[client].processes = signals[client].processes || []).push(String(proc));
      }
    }
  }
  return { known, scores, signals, envFound: env, procs };
}

/**
 * Detect the harness. Options:
 *   { clientsFile, harness (explicit override, bypasses detection),
 *     ask (fn for the fallback question), interactive (bool),
 *     defaultHarness (used when ambiguous && !interactive) }
 * Returns { client, display, confidence, signals, ambiguous, asked,
 *           resolved: 'flag'|'detected'|'asked'|'defaulted', note }.
 */
function detectHarness(options = {}) {
  const clientsFile = options.clientsFile || path.join(__dirname, '..', 'contract', 'clients.json');

  // 0. Explicit flag wins — never contradicted by a guess.
  if (options.harness) {
    const known = scoreClients(clientsFile).known;
    if (!known.includes(options.harness)) {
      const err = new Error(`Unknown harness "${options.harness}". Known: ${known.join(', ')}`);
      err.code = 'UNKNOWN_HARNESS';
      throw err;
    }
    return {
      client: options.harness, display: harnessDisplay(options.harness),
      confidence: 'flag', signals: {}, ambiguous: false, asked: false,
      resolved: 'flag', note: 'harness set explicitly',
    };
  }

  const { known, scores, signals } = scoreClients(clientsFile);
  const ranked = known
    .map((c) => ({ client: c, score: scores[c] }))
    .sort((a, b) => (b.score - a.score) || (known.indexOf(a.client) - known.indexOf(b.client)));
  const top = ranked[0];
  const runnerUp = ranked[1];

  // 1. Clear winner -> auto. No question.
  if (top.score >= 2 && runnerUp.score < top.score) {
    return {
      client: top.client, display: harnessDisplay(top.client),
      confidence: top.score >= 3 ? 'env' : 'process',
      signals: signals[top.client], ambiguous: false, asked: false,
      resolved: 'detected', note: top.score >= 3 ? 'environment markers' : 'ancestor process chain',
    };
  }

  // 2. Ambiguous (tie or no evidence) -> the ONE fallback question.
  const ambiguous = true;
  if (options.ask && options.interactive) {
    const client = options.ask({ candidates: ranked, signals });
    if (client) {
      return {
        client, display: harnessDisplay(client), confidence: 'asked',
        signals: signals[client] || {}, ambiguous, asked: true,
        resolved: 'asked', note: 'ambiguous detection — asked',
      };
    }
  }

  // 3. Non-interactive ambiguity: resolve by explicit default or hermes-first
  //    preference — labeled as a default, never presented as a detection.
  let pick = options.defaultHarness;
  if (!pick || !known.includes(pick)) {
    const hermesRoot = path.join(os.homedir(), '.hermes', 'hermes-agent');
    pick = fs.existsSync(hermesRoot) ? 'hermes' : known[0];
  }
  return {
    client: pick, display: harnessDisplay(pick), confidence: 'none',
    signals: signals[pick] || {}, ambiguous, asked: false,
    resolved: 'defaulted', note: 'no distinctive markers — defaulted (pass --harness to pin)',
  };
}

function harnessDisplay(client) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'contract', 'clients.json'), 'utf8'));
    return data.clients[client].display || client;
  } catch (e) { return client; }
}

module.exports = { detectHarness, envSignals, ancestorProcesses, scoreClients, ASK_ONLY };
