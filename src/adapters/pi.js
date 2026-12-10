'use strict';
/**
 * Pi adapter (P3) — earendil-works/pi coding agent.
 *
 * STATUS TODAY: NOT INSTALLED on this machine → availability().installed is
 * false and runSession refuses (honest). The recipe below is from the
 * harness-configs pi page (fetched 2026-12-10, HTTP 200); the trace wiring is
 * generated at prepare() time once the binary exists and the CLI surface has
 * been verified. Nothing here claims Pi works until its own trace runs.
 *
 * Recipe notes (from harness-configs/pi):
 *   - providers in ~/.pi/agent/models.json: openai + anthropic route their
 *     catalogs through https://api.enmaas.devshift.net[, /v1]; one `enmaas`
 *     provider pins rits/... hosted models (GLM 5.3 text-only; penalties 0).
 *   - auth in ~/.pi/agent/auth.json (0600) — supports "!command" keys so the
 *     EnMaaS key never lands on disk ("key": "!printenv ENMAAS_API_KEY").
 *   - PI_CODING_AGENT_DIR env can relocate the agent dir → per-trace home.
 *   - Pi surfaces: extensions (TS, FULL system permissions — kirk-v2 R2),
 *     skills (markdown), print/JSON CLI mode for automation.
 */
const fs = require('fs');
const path = require('path');
const { spawnLogged } = require('../proc_run.js');
const registry = require('./registry.js');

const ID = 'pi';
const DISPLAY = 'Pi coding agent (earendil-works/pi)';
const MODEL = process.env.GEARBOX_PI_MODEL || 'rits/zai-org/glm-5-3';
const MCP_JS = path.join(__dirname, '..', '..', 'src', 'mcp.js');

/** Pi has no MCP client of its own; the CLI one-shot surface IS the contract (hosts/README surface 2). */
function toolsNote(ctx) {
  return [
    '',
    'GEARBOX TOOL ACCESS in this harness: you have NO gearbox MCP tools here.',
    'Call them through the gearbox CLI (one line each, shell runs it):',
    `  node ${MCP_JS} gearbox.route --json '{"task_class":"compass_lookup","complexity":2}'`,
    `  node ${MCP_JS} gearbox.budget_status`,
    `  node ${MCP_JS} gearbox.ledger_append --json '{"task":"<short label>","task_class":"<class>","task_id":"<given task_id>","cost_basis":"unknown"}' --client ${ID}`,
    '(Whenever a brief says "call the gearbox MCP tool X", run these CLI equivalents instead. Same core, same contract.)',
  ].join('\n');
}

const capabilities = { mcp_native: false, cli_surface: true, headless: true, hook_rows: false, enmaas_metered: 'provider blocks in models.json (per-trace agent dir)' };

function availability() {
  const bin = registry.whichBin('pi');
  return { installed: Boolean(bin), detail: bin ? `binary at ${bin} (v1.9.0, npm @earendil-works/pi-coding-agent)` : 'not installed — npm i -g --ignore-scripts @earendil-works/pi-coding-agent' };
}

/** Per-trace clean-room agent dir (PI_CODING_AGENT_DIR semantics, via --agent-dir). */
function prepare({ jobDir, ctx }) {
  const wiring = path.join(jobDir, 'wiring');
  const agentDir = path.join(wiring, 'pi-agent');
  fs.mkdirSync(agentDir, { recursive: true });

  // Key never lands on disk: "!printenv ENMAAS_API_KEY" (harness-configs pi recipe).
  const auth = {
    openai: { type: 'api_key', key: '!printenv ENMAAS_API_KEY' },
    anthropic: { type: 'api_key', key: '!printenv ENMAAS_API_KEY' },
    enmaas: { type: 'api_key', key: '!printenv ENMAAS_API_KEY' },
  };
  const models = {
    providers: {
      enmaas: {
        baseUrl: 'https://api.enmaas.devshift.net/v1',
        api: 'openai-completions',
        models: [{
          id: MODEL,
          name: 'GLM 5.3 (EnMaaS)',
          reasoning: true,
          input: ['text'],
          contextWindow: 1048576,
          maxTokens: 131072,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          compat: { supportsDeveloperRole: false },
          samplingParams: { frequency_penalty: 0, presence_penalty: 0 },
        }],
      },
    },
  };
  const authFile = path.join(agentDir, 'auth.json');
  const modelsFile = path.join(agentDir, 'models.json');
  fs.writeFileSync(authFile, JSON.stringify(auth, null, 2) + '\n', 'utf8');
  fs.writeFileSync(modelsFile, JSON.stringify(models, null, 2) + '\n', 'utf8');
  try { fs.chmodSync(authFile, 0o600); fs.chmodSync(modelsFile, 0o600); } catch (e) { /* best effort */ }
  return { ok: true, files: [authFile, modelsFile], agent_dir: agentDir, model: MODEL };
}

async function runSession(o) {
  const { role, brief, cwd, jobDir, timeoutMs } = o;
  if (!process.env.ENMAAS_API_KEY) {
    return { ok: false, engine: 'pi', resultText: '', costObservation: { cost_usd: null, basis: 'unknown', source: 'n/a' }, error: 'ENMAAS_API_KEY not in the factory process env (export from keychain); refusing to fake a session' };
  }
  const agentDir = path.join(jobDir, 'wiring', 'pi-agent');
  const logFile = path.join(jobDir, 'logs', `${role}_${Date.now()}.log`);
  const r = await spawnLogged('pi', ['-p', '--mode', 'json', '--model', MODEL, '--agent-dir', agentDir, brief], {
    cwd, env: process.env, timeoutMs: timeoutMs || 900000, logFile,
  });
  return normalize(r, { logFile });
}

function normalize(r, meta) {
  const { logFile } = meta;
  let resultText = '';
  let usage = null;
  const readAssistant = (entry) => {
    if (!entry || entry.role !== 'assistant') return;
    if (Array.isArray(entry.content)) {
      const txt = entry.content.filter((c) => c && c.type === 'text').map((c) => c.text).join('');
      if (txt) resultText = txt;
    }
    if (entry.usage) usage = entry.usage;
  };
  for (const line of (r.stdout || '').split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    let ev = null;
    try { ev = JSON.parse(t); } catch (e) { continue; }
    // pi -p --mode json wraps assistant turns in ev.messages[] (session_end/message_end
    // events), each with content[] and usage on the assistant entry.
    if (Array.isArray(ev.messages)) ev.messages.forEach(readAssistant);
    readAssistant(ev); // some events carry the assistant entry at top level
  }
  let costObservation = { cost_usd: null, basis: 'unknown', source: 'no usage reported' };
  if (usage) {
    const inTok = usage.input || 0;
    const cached = usage.cacheRead || 0;
    const out = usage.output || 0;
    const cost = ((inTok - cached) / 1e6) * 1.2 + (cached / 1e6) * 0.12 + (out / 1e6) * 4.0;
    costObservation = { cost_usd: +cost.toFixed(6), basis: 'estimated', source: `GLM-5-3 list prices × measured tokens (in ${inTok}/cacheRead ${cached}/out ${out})` };
  }
  return {
    ok: r.status === 0 && resultText.length > 0,
    engine: `pi -p (${MODEL})`, model: MODEL, provider: 'enmaas-chat',
    resultText, costObservation, mcpEvidence: { surface: 'gearbox CLI one-shots (no native MCP in pi)' },
    latency_ms: r.durationMs, exit: r.status, timedOut: r.timedOut,
    error: r.status !== 0 ? `pi exited ${r.status}` : null,
    logBasename: path.basename(logFile),
  };
}

module.exports = { id: ID, display: DISPLAY, capabilities, availability, prepare, runSession, toolsNote };
