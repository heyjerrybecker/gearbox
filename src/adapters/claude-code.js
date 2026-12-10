'use strict';
/**
 * Claude Code adapter (P1) — the harness closest to Hermes.
 *
 * Headless worker/reviewer sessions: `claude -p` (print mode) with a
 * per-trace MCP config (--mcp-config wiring/mcp.json) that points ONLY at
 * the gearbox core. Sessions run in the job dir's work/ (worker) or jobDir
 * (reviewer) with `acceptEdits` + an explicit tool allowlist — the adapter
 * surface is narrower than the host (kirk-v2 R2).
 *
 * Enforced-grade rows: a project-scope PostToolUse hook (work/.claude/
 * settings.json → src/hooks/claude_posttooluse.js) appends one enforced:true
 * ledger row per file write during worker sessions. Whether the host honored
 * the project hook is recorded per trace (P1 acceptance: documented either
 * way, never assumed).
 *
 * Honest limits specific to this host (hosts/claude-code.md):
 *   - Jerry's global ~/.claude/settings.json already pins EnMaaS
 *     (ANTHROPIC_BASE_URL + apiKeyHelper) — session spend is EnMaaS-routed
 *     and meter-visible. On any other machine, non-EnMaaS spend is invisible.
 *   - Route results stay advisory; the session model is claude-haiku-5-5 here.
 *   - Global SessionStart/UserPromptSubmit/Stop hooks from user settings also
 *     run (they belong to the machine's owner, not the factory).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnLogged } = require('../proc_run.js');
const registry = require('./registry.js');

const ID = 'claude-code';
const DISPLAY = 'Claude Code (CLI/Desktop)';
const MODEL = process.env.GEARBOX_CLAUDE_MODEL || 'claude-haiku-5-5';
const MCP_TOOLS = [
  'mcp__gearbox__gearbox_route',
  'mcp__gearbox__gearbox_ledger_append',
  'mcp__gearbox__gearbox_budget_status',
  'mcp__gearbox__gearbox_verify',
  'mcp__gearbox__gearbox.route',
  'mcp__gearbox__gearbox.ledger_append',
  'mcp__gearbox__gearbox.budget_status',
  'mcp__gearbox__gearbox.verify',
];

const capabilities = { mcp_native: true, headless: true, hook_rows: true, enmaas_metered: 'host-level (settings.json)' };

function availability() {
  const bin = registry.whichBin('claude');
  return { installed: Boolean(bin), detail: bin ? `binary at ${bin}` : '`claude` not on PATH' };
}

/** Per-trace wiring: MCP server config + project-scope PostToolUse hook. */
function prepare({ jobDir, ctx, repoRoot }) {
  const wiring = path.join(jobDir, 'wiring');
  fs.mkdirSync(wiring, { recursive: true });

  // MCP server for this harness's sessions only (never installed globally).
  const mcp = {
    mcpServers: {
      gearbox: {
        command: 'node',
        args: [path.join(repoRoot, 'src', 'mcp.js')],
        env: {
          GEARBOX_CLIENT: ID,
          GEARBOX_BUDGET_DIR: ctx.budgetDir,
          GEARBOX_LEDGER_PATH: ctx.ledgerPath,
        },
      },
    },
  };
  const mcpFile = path.join(wiring, 'mcp.json');
  fs.writeFileSync(mcpFile, JSON.stringify(mcp, null, 2) + '\n', 'utf8');

  // Hook config passed DETERMINISTICALLY via --settings (project-settings
  // discovery is ambiguous under git roots). Hook rows carry enforced:true.
  const settings = {
    hooks: {
      PostToolUse: [
        {
          matcher: 'Write|Edit',
          hooks: [
            {
              type: 'command',
              command: `node ${JSON.stringify(path.join(repoRoot, 'src', 'hooks', 'claude_posttooluse.js'))}`,
              timeout: 10,
            },
          ],
        },
      ],
    },
  };
  const settingsFile = path.join(wiring, 'settings-with-hook.json');
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + '\n', 'utf8');

  fs.writeFileSync(path.join(wiring, 'README.md'), [
    '# claude-code wiring (this trace only)',
    '',
    `- MCP: \`--mcp-config ${mcpFile}\` (server: gearbox core, GEARBOX_CLIENT=${ID})`,
    `- Hook: \`--settings ${settingsFile}\` · PostToolUse(Write|Edit) → enforced:true ledger rows`,
    `- Session model: ${MODEL} (pinned for cost discipline; route results stay advisory)`,
    `- EnMaaS routing: the machine's global ~/.claude/settings.json (ANTHROPIC_BASE_URL) — not touched by the factory`,
    '',
    'User-scope install (the real install story):',
    '',
    '```',
    `claude mcp add gearbox --scope user --env GEARBOX_CLIENT=${ID} --env GEARBOX_BUDGET_DIR=${ctx.budgetDir} -- node ${path.join(repoRoot, 'src', 'mcp.js')}`,
    '```',
    '',
    'Rollback: `claude mcp remove gearbox --scope user`.',
  ].join('\n') + '\n', 'utf8');

  return { ok: true, files: [mcpFile, settingsFile], model: MODEL, settings_file: settingsFile };
}

/** One headless session. Returns a normalized result for the factory. */
async function runSession(o) {
  const { role, brief, briefFile, cwd, jobDir, ctx, timeoutMs, traceId, repoRoot } = o;
  const wiring = path.join(jobDir, 'wiring', 'mcp.json');
  const settingsFile = path.join(jobDir, 'wiring', 'settings-with-hook.json');
  const logFile = path.join(jobDir, 'logs', `${role}_${Date.now()}.log`);
  const env = {
    ...process.env,
    GEARBOX_CLIENT: ID,
    GEARBOX_BUDGET_DIR: ctx.budgetDir,
    GEARBOX_LEDGER_PATH: ctx.ledgerPath,
    GEARBOX_TRACE_ID: traceId,
  };
  const allowed = [...MCP_TOOLS, 'Read', 'Write', 'Edit', 'Glob', 'Grep'];
  const args = [
    '-p', '--model', MODEL,
    '--output-format', 'json',
    '--mcp-config', wiring,
    '--settings', settingsFile,
    '--permission-mode', 'acceptEdits',
    '--max-turns', '40',
    '--allowedTools', ...allowed,
  ];
  const r = await spawnLogged('claude', args, {
    cwd, env, timeoutMs: timeoutMs || 900000, logFile, stdinText: brief,
  });
  return normalize(r, { role, MODEL, logFile, jobDir });
}

function normalize(r, meta) {
  const { role, MODEL, logFile, jobDir } = meta;
  let parsed = null;
  try { parsed = JSON.parse(r.stdout); } catch (e) { /* keep null */ }
  const resultText = parsed && typeof parsed.result === 'string'
    ? parsed.result
    : (r.stdout || '').split('\n').filter(Boolean).slice(-3).join('\n');
  const usage = parsed && parsed.usage && typeof parsed.usage === 'object' ? parsed.usage : null;
  let costObservation = { cost_usd: null, basis: 'unknown', source: 'no usage reported' };
  if (usage) {
    const hostCost = usage.total_cost_usd !== undefined ? usage.total_cost_usd
      : (usage.cost && typeof usage.cost.total_cost_usd === 'number' ? usage.cost.total_cost_usd : undefined);
    if (typeof hostCost === 'number') {
      costObservation = { cost_usd: +hostCost.toFixed(6), basis: 'estimated', source: 'host-reported (list-price basis)' };
    } else {
      const tokens = {
        input_tokens: (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0),
        cached_input_tokens: usage.cache_read_input_tokens || 0,
        output_tokens: usage.output_tokens || 0,
      };
      const est = estimateFromTokens(MODEL, tokens);
      costObservation = est;
    }
  }
  const mcpEvidence = {
    num_turns: parsed ? parsed.num_turns : null,
    permission_denials: parsed && Array.isArray(parsed.permission_denials) ? parsed.permission_denials.length : null,
    hook_rows_expected: role === 'implement' || role === 'revise',
  };
  const ok = r.status === 0 && (!parsed || parsed.is_error !== true);
  return {
    ok, engine: `claude -p (${MODEL})`, model: MODEL, provider: 'enmaas-anthropic',
    resultText, costObservation, mcpEvidence, latency_ms: r.durationMs,
    exit: r.status, timedOut: r.timedOut, error: r.status !== 0 ? `claude exited ${r.status}` : null,
    logBasename: path.basename(logFile),
  };
}

function estimateFromTokens(model, tokens) {
  const prices = { 'claude-haiku-5-5': { in: 0.1, out: 0.5 } };
  const p = prices[model] || { in: 1.2, out: 4.0 };
  const cost = (tokens.input_tokens / 1e6) * p.in + (tokens.output_tokens / 1e6) * p.out;
  return { cost_usd: +cost.toFixed(6), basis: 'estimated', source: `list prices (${model}) × measured tokens` };
}

module.exports = { id: ID, display: DISPLAY, capabilities, availability, prepare, runSession };
