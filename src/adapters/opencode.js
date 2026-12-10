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
 * Permission pinning (t_896eb435, deny-first — mirrors the claude-code
 * adapter's --allowedTools + acceptEdits posture):
 *   - Sessions run WITHOUT `--auto`. The generated opencode.json pins
 *     `permissions` (ordered rules, last-match-wins; a catch-all deny comes
 *     FIRST, so the usable surface is exactly what a later rule re-allows:
 *     reads/writes inside this trace's job dir, glob/grep, and the gearbox
 *     MCP tools — nothing else, including future/unknown actions).
 *   - `policies` hard-deny what --auto/saved-approvals/agent rules could
 *     otherwise re-open: every provider except zai (EnMaaS baseURL), every
 *     MCP server except gearbox, shell/webfetch/websearch/execute/subagent/
 *     question/external_directory.
 *
 * Honest limits (hosts/opencode.md):
 *   - glob/grep permission resources are patterns, not paths — their scan
 *     scope is OpenCode's own location semantics (not path-fenced here).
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

/**
 * Deny-first permission rules for a trace's clean-room config
 * (OpenCode v2.5.1 semantics: ordered, last-match-wins over
 * {action, resource, effect}; `*`/`?` wildcards; no rule → ask).
 *
 * Every agent's default base policy starts with allow-all, so real pinning
 * needs the catch-all deny FIRST and every allow AFTER it — anything not
 * re-allowed below resolves to deny, including unknown future actions.
 * Resource shapes (v2 docs): in-Location paths are location-relative;
 * external paths are canonical absolute; `..` escapes stay denied.
 */
function pinnedPermissions(jobDir) {
  const inTrace = `${jobDir}/*`;
  const deny = (action, resource) => ({ action, resource, effect: 'deny' });
  const allow = (action, resource) => ({ action, resource, effect: 'allow' });
  return [
    // (1) allowlist floor: nothing is permitted unless explicitly re-allowed below
    deny('*', '*'),
    // (2) hard classes, named for the card even though (1) already covers them;
    //     the policies layer re-enforces every one of these past --auto
    deny('shell', '*'),          // no in-session shell (claude-code allowlist has no Bash)
    deny('webfetch', '*'),       // no web egress; only network path left is the model API → EnMaaS baseURL
    deny('websearch', '*'),
    deny('execute', '*'),        // Code Mode off
    deny('subagent', '*'),
    deny('skill', '*'),
    deny('question', '*'),
    deny('generate_image', '*'),
    // (3) the file surface, fenced to this trace's job dir:
    allow('read', '*'), allow('edit', '*'),
    deny('external_directory', '*'),            // nothing outside the Location/worktree
    deny('read', '/*'), deny('edit', '/*'),     // absolute paths …
    deny('read', '..*'), deny('edit', '..*'),   // … and ../ escapes …
    deny('read', '*../*'), deny('edit', '*../*'),
    allow('read', inTrace), allow('edit', inTrace), // … re-allowed only inside this trace's job dir
    // (4) read-only search tools (resources are patterns; scoping is OpenCode's own)
    allow('glob', '*'), allow('grep', '*'),
    // (5) the gearbox MCP tool allowlist — the only callable tools.
    //     v2 names MCP permission actions `<server>_<tool>` with dots
    //     normalized to `_`, so gearbox.route and gearbox_route both match.
    allow('gearbox_gearbox_route', '*'),
    allow('gearbox_gearbox_ledger_append', '*'),
    allow('gearbox_gearbox_budget_status', '*'),
    allow('gearbox_gearbox_verify', '*'),
  ];
}

/**
 * Policy statements (v2 `policies`): binary, never prompt, evaluated AFTER
 * permission rules and saved approvals — they turn allow/ask into deny and
 * can never grant access, so --auto residue and "Allow always" approvals
 * cannot widen the surface. Within one file the last matching statement
 * wins, so wildcards come first and the zai/gearbox allows come after.
 */
const PINNED_POLICIES = [
  { action: 'provider.use', resource: '*', effect: 'deny' },
  { action: 'provider.use', resource: 'zai', effect: 'allow' }, // zai = EnMaaS baseURL block in this config
  { action: 'integration.connect', resource: '*', effect: 'deny' },
  { action: 'integration.use', resource: '*', effect: 'deny' },
  { action: 'integration.use', resource: 'zai', effect: 'allow' }, // a provider from opencode.json is used by its provider ID
  { action: 'mcp.use', resource: '*', effect: 'deny' },
  { action: 'mcp.use', resource: 'gearbox', effect: 'allow' }, // the only MCP server this trace wires
  { action: 'skill.use', resource: '*', effect: 'deny' },
  { action: 'plugin.use', resource: '*', effect: 'deny' },
  { action: 'websearch.use', resource: '*', effect: 'deny' },
  { action: 'experimental.server.pair', resource: '*', effect: 'deny' }, // no remote pairing; traces are --standalone
  // hard tool denies the permission rules can never re-open:
  { action: 'tool.use', resource: 'shell:*', effect: 'deny' },
  { action: 'tool.use', resource: 'webfetch:*', effect: 'deny' },
  { action: 'tool.use', resource: 'websearch:*', effect: 'deny' },
  { action: 'tool.use', resource: 'execute:*', effect: 'deny' },
  { action: 'tool.use', resource: 'subagent:*', effect: 'deny' },
  { action: 'tool.use', resource: 'question:*', effect: 'deny' },
  { action: 'tool.use', resource: 'external_directory:*', effect: 'deny' },
];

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
    permissions: pinnedPermissions(jobDir),
    policies: PINNED_POLICIES,
  };
  const cfgFile = path.join(cfgDir, 'opencode.json');
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(wiring, 'README.md'), [
    '# opencode wiring (this trace only)',
    '',
    `- OPENCODE_CONFIG_DIR=${cfgDir} with --standalone (private server; harness-configs documented clean-room)`,
    `- zai/glm-5.3 → rits/zai-org/glm-5-3 via EnMaaS (key from ENMAAS_API_KEY env, never on disk)`,
    `- gearbox MCP server: GEARBOX_CLIENT=${ID}`,
    `- Permission pinning (t_896eb435, deny-first): catch-all deny first, then allowlists for`,
    `  reads/writes inside THIS trace's job dir (${jobDir}), glob/grep, and the gearbox MCP`,
    `  tools only. Policies hard-deny shell, web, subagents, skills, questions, Code Mode,`,
    `  every other provider, and every other MCP server. Sessions run WITHOUT --auto`,
    `  (the pinned config is the boundary, not the flag).`,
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
  const args = [...sessionArgs(), brief];
  const r = await spawnLogged('opencode', args, { cwd, env, timeoutMs: timeoutMs || 900000, logFile });
  return normalize(r, { logFile });
}

/**
 * CLI args for one headless factory session — deliberately WITHOUT `--auto`
 * (t_896eb435). The pinned permissions/policies in the clean-room config are
 * the boundary; there is no approval residue for a flag to widen. Exported
 * so tests can assert the flag is gone.
 */
function sessionArgs() {
  return ['--standalone', 'run', '--archived', '--format', 'json'];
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

module.exports = { id: ID, display: DISPLAY, capabilities, availability, prepare, runSession, toolsNote, sessionArgs, pinnedPermissions, PINNED_POLICIES };
