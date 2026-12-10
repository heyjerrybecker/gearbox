'use strict';
/**
 * Goose adapter (P3) — Block's goose (block-goose-cli 1.62 [V 2026-12-10]).
 *
 * Install state (fresh, this machine): ~/.config/goose/custom_providers/
 * custom_enmaas.json (current schema: engine "openai" + FULL base_url with
 * /chat/completions path per goose-docs.ai — the older harness-configs
 * api_type/base_path shape is REJECTED by 1.62, recorded in hosts/goose.md)
 * + ~/.config/goose/config.yaml (default provider custom_enmaas, GLM 5.3,
 * gearbox stdio MCP under extensions). Key comes from
 * CUSTOM_ENMAAS_API_KEY at run time (api_key_env), keychain-sourced.
 *
 * Honest limits (hosts/goose.md):
 *   - `goose run` prints no token/cost telemetry in v1.62 → rows carry
 *     cost_basis "unknown" for this harness (unknown ≠ zero), noted per trace.
 *   - Goose honors GOOSE_PROVIDER/GOOSE_MODEL envs; the config.yaml pins
 *     the same defaults the trace uses.
 */
const fs = require('fs');
const path = require('path');
const { spawnLogged } = require('../proc_run.js');
const registry = require('./registry.js');

const ID = 'goose';
const DISPLAY = 'Goose (Block)';
const MODEL = process.env.GEARBOX_GOOSE_MODEL || 'rits/zai-org/glm-5-3';
const PROVIDER = process.env.GEARBOX_GOOSE_PROVIDER || 'custom_enmaas';

/** Goose surfaces MCP tools from the gearbox extension in-session. */
function toolsNote() {
  return [
    '',
    'GEARBOX TOOL ACCESS: this harness has a gearbox MCP extension configured (server id "gearbox").',
    'When a brief says "call the gearbox MCP tool X", use the matching tool in your tool list',
    '(names appear like gearbox_route / gearbox_ledger_append / gearbox_budget_status — dots may render as underscores).',
  ].join('\n');
}

const capabilities = { mcp_native: true, headless: true, hook_rows: false, enmaas_metered: 'custom_enmaas provider (api_key_env, run-time env key)' };

function availability() {
  const bin = registry.whichBin('goose');
  const cfg = path.join(process.env.HOME || '', '.config', 'goose', 'custom_providers', 'custom_enmaas.json');
  const yaml = path.join(process.env.HOME || '', '.config', 'goose', 'config.yaml');
  return {
    installed: Boolean(bin),
    detail: bin
      ? `binary at ${bin} (block-goose-cli 1.62)${fs.existsSync(cfg) ? '; custom_enmaas provider present' : '; custom_enmaas provider MISSING'}${fs.existsSync(yaml) ? '; config.yaml present' : ''}`
      : 'not installed — brew install block-goose-cli',
  };
}

function prepare({ jobDir }) {
  const wiring = path.join(jobDir, 'wiring');
  fs.mkdirSync(wiring, { recursive: true });
  fs.writeFileSync(path.join(wiring, 'README.md'), [
    '# goose wiring (user-level install, used by this trace)',
    '',
    'The goose install is user-level by design (fresh machine, vendor-standard paths):',
    '- ~/.config/goose/custom_providers/custom_enmaas.json — engine "openai", full base_url (…/v1/chat/completions), api_key_env CUSTOM_ENMAAS_API_KEY',
    '- ~/.config/goose/config.yaml — GOOSE defaults custom_enmaas/rits/zai-org/glm-5-3 + extensions.gearbox (stdio MCP → src/mcp.js, GEARBOX_CLIENT=goose)',
    '',
    'Run-time env (never on disk in this repo):',
    '  CUSTOM_ENMAAS_API_KEY=$(security find-generic-password -a $USER -s enmaas-api-key -w)',
    '',
    'Command: goose run -t "<brief>" (GOOSE_PROVIDER/GOOSE_MODEL envs pin provider/model).',
    'Rollback: delete ~/.config/goose/{config.yaml,custom_providers/custom_enmaas.json} — goose was not configured before this work.',
  ].join('\n') + '\n', 'utf8');
  const ok = fs.existsSync(path.join(process.env.HOME || '', '.config', 'goose', 'custom_providers', 'custom_enmaas.json'));
  return { ok, files: [path.join(wiring, 'README.md')], model: MODEL, provider: PROVIDER };
}

async function runSession(o) {
  const { role, brief, cwd, timeoutMs } = o;
  if (!process.env.CUSTOM_ENMAAS_API_KEY) {
    return { ok: false, engine: 'goose', resultText: '', costObservation: { cost_usd: null, basis: 'unknown', source: 'n/a' }, error: 'CUSTOM_ENMAAS_API_KEY not in the factory process env (export from keychain); refusing to fake a session' };
  }
  const logFile = path.join(o.jobDir, 'logs', `${role}_${Date.now()}.log`);
  const env = { ...process.env, GOOSE_PROVIDER: PROVIDER, GOOSE_MODEL: MODEL };
  const r = await spawnLogged('goose', ['run', '-t', brief], {
    cwd, env, timeoutMs: timeoutMs || 900000, logFile,
  });
  return normalize(r, { logFile });
}

function normalize(r, meta) {
  const { logFile } = meta;
  // goose run prints an ASCII banner then the reply; strip the banner lines.
  const lines = (r.stdout || '').split('\n');
  const start = lines.findIndex((l) => /goose is ready/i.test(l));
  const resultText = (start >= 0 ? lines.slice(start + 1) : lines).join('\n').trim();
  return {
    ok: r.status === 0 && resultText.length > 0,
    engine: `goose run (${PROVIDER}/${MODEL})`, model: MODEL, provider: 'enmaas-chat',
    resultText,
    costObservation: { cost_usd: null, basis: 'unknown', source: 'goose v1.62 run prints no token/cost telemetry — unknown ≠ zero' },
    mcpEvidence: { note: 'evidence is model-written ledger rows + tool usage inside the session log' },
    latency_ms: r.durationMs, exit: r.status, timedOut: r.timedOut,
    error: r.status !== 0 ? `goose exited ${r.status}` : null,
    logBasename: path.basename(logFile),
  };
}

module.exports = { id: ID, display: DISPLAY, capabilities, availability, prepare, runSession, toolsNote };
