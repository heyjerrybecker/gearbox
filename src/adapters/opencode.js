'use strict';
/**
 * OpenCode adapter (P3) — OpenCode v2 (`@opencode/cli` 2.5.1 [V 2026-12-10]).
 *
 * Clean-room per trace: OPENCODE_CONFIG_DIR points at wiring/opencode-config
 * (the harness-configs recipe's documented clean-room mechanism) and
 * `--standalone` runs a private server, so the trace never touches the
 * machine's background server state. ENMAAS_API_KEY comes from the factory
 * process env (keychain-sourced at launch — never on disk in this repo).
 *
 * Honest limits (hosts/opencode.md):
 *   - `--auto` auto-approves permissions not explicitly denied — the trace's
 *     permission surface is OpenCode's own; narrower pinning is config work.
 *   - Cost numbers are host-reported estimates over measured tokens.
 *   - The v2 background server is never used by traces.
 */
const fs = require('fs');
const path = require('path');
const { spawnLogged } = require('../proc_run.js');
const registry = require('./registry.js');

const ID = 'opencode';
const DISPLAY = 'OpenCode (v2)';
const MODEL = process.env.GEARBOX_OPENCODE_MODEL || 'zai/glm-5.3';

/** OpenCode v2 exposes gearbox MCP tools in-session (gearbox_* naming varies — let the worker use the listed names). */
function toolsNote() {
  return [
    '',
    'GEARBOX TOOL ACCESS: this harness has the gearbox MCP server configured (server id "gearbox").',
    'When a brief says "call the gearbox MCP tool X", use the matching tool from your tool list',
    '(names appear like gearbox_route / gearbox_ledger_append / gearbox_budget_status — dots may render as underscores).',
  ].join('\n');
}

const capabilities = { mcp_native: true, headless: true, hook_rows: false, enmaas_metered: 'zai provider block (baseURL + ENMAAS_API_KEY env)' };

function availability() {
  const bin = registry.whichBin('opencode');
  return { installed: Boolean(bin), detail: bin ? `binary at ${bin} (v2.5.1)` : 'not installed — curl -fsSL https://opencode.ai/v2/install | bash (v2.x required)' };
}

function prepare({ jobDir, ctx, repoRoot }) {
  const wiring = path.join(jobDir, 'wiring');
  const cfgDir = path.join(wiring, 'opencode-config');
  fs.mkdirSync(cfgDir, { recursive: true });
  const cfg = {
    $schema: 'https://opencode.ai/config.json',
    model: MODEL,
    share: 'disabled',
    providers: {
      zai: {
        settings: { baseURL: 'https://api.enmaas.devshift.net/v1' },
        env: ['ENMAAS_API_KEY'],
        models: {
          'glm-5.3': {
            modelID: 'rits/zai-org/glm-5-3',
            limit: { context: 1048576, output: 131072 },
            compatibility: { supportsDeveloperRole: false },
          },
        },
      },
    },
    mcp: {
      gearbox: {
        type: 'local',
        command: ['node', path.join(repoRoot, 'src', 'mcp.js')],
        environment: {
          GEARBOX_CLIENT: ID,
          GEARBOX_BUDGET_DIR: ctx.budgetDir,
          GEARBOX_LEDGER_PATH: ctx.ledgerPath,
        },
        enabled: true,
      },
    },
  };
  const cfgFile = path.join(cfgDir, 'opencode.json');
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(wiring, 'README.md'), [
    '# opencode wiring (this trace only)',
    '',
    `- OPENCODE_CONFIG_DIR=${cfgDir} with --standalone (private server; harness-configs documented clean-room)`,
    `- zai/glm-5.3 → rits/zai-org/glm-5-3 via EnMaaS (key from ENMAAS_API_KEY env, never on disk)`,
    `- gearbox MCP server: GEARBOX_CLIENT=${ID}`,
    '',
    'User-scope install (real install story):',
    '```',
    `opencode mcp add gearbox --global --env GEARBOX_CLIENT=${ID} --env GEARBOX_BUDGET_DIR=${ctx.budgetDir} -- node ${path.join(repoRoot, 'src', 'mcp.js')}`,
    '```',
    'Rollback: `opencode mcp remove gearbox --global`.',
  ].join('\n') + '\n', 'utf8');
  return { ok: true, files: [cfgFile], config_dir: cfgDir, model: MODEL };
}

async function runSession(o) {
  const { role, brief, cwd, jobDir, timeoutMs } = o;
  if (!process.env.ENMAAS_API_KEY) {
    return { ok: false, engine: 'opencode', resultText: '', costObservation: { cost_usd: null, basis: 'unknown', source: 'n/a' }, error: 'ENMAAS_API_KEY not in the factory process env (export from keychain); refusing to fake a session' };
  }
  const cfgDir = path.join(jobDir, 'wiring', 'opencode-config');
  const logFile = path.join(jobDir, 'logs', `${role}_${Date.now()}.log`);
  const env = { ...process.env, OPENCODE_CONFIG_DIR: cfgDir };
  const args = ['--standalone', 'run', '--archived', '--auto', '--format', 'json', brief];
  const r = await spawnLogged('opencode', args, { cwd, env, timeoutMs: timeoutMs || 900000, logFile });
  return normalize(r, { logFile });
}

function normalize(r, meta) {
  const { logFile } = meta;
  let resultText = '';
  let lastCost = null;
  let lastTokens = null;
  const toolParts = [];
  for (const line of (r.stdout || '').split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    let ev = null;
    try { ev = JSON.parse(t); } catch (e) { continue; }
    const part = ev.part || ev;
    if (part && part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
      resultText = part.text; // last text part of the stream = final reply
    }
    if (part && part.type === 'step-finish' && typeof part.cost === 'number') {
      lastCost = part.cost; lastTokens = part.tokens || null;
    }
    if (part && (part.type === 'tool-invocation' || part.type === 'tool_call')) {
      toolParts.push(part.tool || part.name || 'tool');
    }
  }
  let costObservation = { cost_usd: null, basis: 'unknown', source: 'no usage reported' };
  if (typeof lastCost === 'number') {
    costObservation = { cost_usd: +lastCost.toFixed(6), basis: 'estimated', source: 'host-reported (OpenCode step-finish cost over measured tokens; list-price basis)' };
  } else if (lastTokens) {
    const inTok = lastTokens.input || 0;
    const cached = (lastTokens.cache && lastTokens.cache.read) || 0;
    const out = lastTokens.output || 0;
    const cost = ((inTok - cached) / 1e6) * 1.2 + (cached / 1e6) * 0.12 + (out / 1e6) * 4.0;
    costObservation = { cost_usd: +cost.toFixed(6), basis: 'estimated', source: 'GLM-5-3 list prices × measured tokens' };
  }
  return {
    ok: r.status === 0 && (resultText.length > 0 || toolParts.length > 0),
    engine: `opencode --standalone run (${MODEL})`, model: MODEL, provider: 'enmaas-chat',
    resultText, costObservation,
    mcpEvidence: { tool_invocations: toolParts.length, names: toolParts.slice(0, 12) },
    latency_ms: r.durationMs, exit: r.status, timedOut: r.timedOut,
    error: r.status !== 0 ? `opencode exited ${r.status}` : null,
    logBasename: path.basename(logFile),
  };
}

module.exports = { id: ID, display: DISPLAY, capabilities, availability, prepare, runSession, toolsNote };
