'use strict';
/**
 * Gearbox MCP core + CLI (cross-platform P0/P1 substrate, kirk-v2 §3).
 *
 * One core, one contract, thin per-host config. This single file is the whole
 * shared interface: a stdio MCP server (JSON-RPC 2.0, newline-delimited) that
 * any MCP-capable host can spawn, AND a one-shot CLI that any harness —
 * including one with only shell access — can call. No per-host code.
 *
 *   Server:  node src/mcp.js                      (speaks MCP on stdio)
 *   CLI:     node src/mcp.js <tool> [--json '<args>'] [--client <id>]
 *            node src/mcp.js verify
 *            node src/mcp.js tools
 *
 * Tool tiers (Worf-reviewed, kirk-v2 §3):
 *   Tier 0 (read):  gearbox.route, gearbox.skills_list, gearbox.skills_get,
 *                   gearbox.budget_status, gearbox.verify
 *   Tier 1 (write): gearbox.ledger_append  — scrubbed, append-only, allowlisted
 *   Tier 2 (spend): gearbox.delegate — NOT OFFERED. D4 is undecided; the tool
 *                   does not exist here and unknown tools are refused.
 *
 * Honest limits (kirk-v2 §4, mirrored in hosts/README.md):
 *   - route is ADVISORY off-Hermes: Gearbox cannot switch the model a host is
 *     already running as its own session.
 *   - The $300-family meter sees EnMaaS-routed spend only; host-side spend is
 *     invisible to it. Unknown != zero.
 *   - ledger rows written through this surface carry enforced:false (the model
 *     chose to call the tool); only the Hermes delegation hook may write
 *     enforced:true.
 *
 * Security: no secrets are read, returned, or logged. Registration checks
 * report presence only. Snapshots are read in place under the 0600 guard —
 * never copied into host config dirs. Zero npm dependencies.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');

const { routeTask, loadLive } = require('./router.js');
const {
  CONTRACT_VERSION, LEDGER_SCHEMA_VERSION, loadClients, validateRow
} = require('./contract.js');
const { checkRegistration } = require('./registration.js');

const SERVER_NAME = 'gearbox';
const SERVER_VERSION = '1.0.0';
// MCP protocol versions we can speak. On initialize we echo the client's
// version when we know it, otherwise we answer with the newest we support
// (MCP spec: server responds with a version it supports — never a guess).
const SUPPORTED_PROTOCOL_VERSION = '2025-06-18';
const KNOWN_PROTOCOL_VERSIONS = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);

const DEFAULT_BUDGET_DIR = path.join(os.homedir(), '.hermes', 'workforce-budget');
const DEFAULT_LEDGER = path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl');

const ADVISORY_NOTE = 'ADVISORY off-Hermes: Gearbox recommends model+LoE but cannot switch the model your host is already running as its session. Host-side spend is invisible to the Gearbox meter.';

function expandTilde(p) {
  if (p && p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function ctxFromOptions(options = {}) {
  return {
    budgetDir: expandTilde(options.budgetDir || process.env.GEARBOX_BUDGET_DIR || DEFAULT_BUDGET_DIR),
    ledgerPath: expandTilde(options.ledgerPath || process.env.GEARBOX_LEDGER_PATH || DEFAULT_LEDGER),
    clientsFile: options.clientsFile || process.env.GEARBOX_CLIENTS_FILE || undefined,
    client: options.client || process.env.GEARBOX_CLIENT || undefined
  };
}

// --- Tool definitions (tools/list) ------------------------------------------

const TOOLS = [
  {
    name: 'gearbox.route',
    description: `Pick model + LoE + Compass skills for a task class from the live catalog snapshot (Tier 0, read-only). ${ADVISORY_NOTE}`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        task_class: { type: 'string', enum: ['pm_triage', 'ops_summary', 'sec_check', 'compass_lookup'], description: 'Task class' },
        complexity: { type: 'integer', minimum: 1, maximum: 5, description: 'Complexity 1-5 (>=4 escalates when headroom >10%)' },
        headroom_pct: { type: 'number', description: 'Budget headroom percent (default 100)' },
        compass_calls: { type: 'boolean', description: 'True when the task will drive live Compass MCP tool calls (floors to GLM:low)' }
      },
      required: ['task_class']
    }
  },
  {
    name: 'gearbox.skills_list',
    description: 'List Compass skills from the live snapshot (Tier 0, read-only, read in place under the 0600 guard).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Substring filter on name/title/tags (optional)' }
      }
    }
  },
  {
    name: 'gearbox.skills_get',
    description: 'Get one Compass skill entry (name, title, path, tags, excerpt) from the live snapshot (Tier 0, read-only).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', description: 'Exact skill name' }
      },
      required: ['name']
    }
  },
  {
    name: 'gearbox.budget_status',
    description: 'Budget cap, thresholds, ledger-derived EnMaaS-routed month-to-date, and EnMaaS registration status (Tier 0, read-only; no secrets).',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} }
  },
  {
    name: 'gearbox.verify',
    description: 'Install health check: snapshots + 0600 guard, modes, ledger writability, client allowlist, contract version, EnMaaS registration. Run this after wiring any host (Tier 0, read-only).',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} }
  },
  {
    name: 'gearbox.ledger_append',
    description: `Append ONE scrubbed v${CONTRACT_VERSION} row to the shared ledger (Tier 1, append-only). task must be a short label (<=280 chars), never host conversation text; secret-shaped text is rejected. enforced is always false on this path (hook provenance cannot be asserted).`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        task: { type: 'string', description: 'Short task label (scrubbed; <=280 chars)' },
        task_class: { type: 'string', description: 'Task class' },
        client: { type: 'string', description: 'Your client id from contract/clients.json (or set GEARBOX_CLIENT)' },
        agent: { type: 'string', description: 'Agent/role writing the row (optional)' },
        model: { type: 'string' }, provider: { type: 'string' }, loe: { type: 'string' },
        cost_usd: { type: 'number', description: 'Cost if known' },
        cost_basis: { type: 'string', enum: ['measured', 'estimated', 'unknown'], description: 'Required: measured/estimated when cost_usd given, otherwise unknown' },
        latency_ms: { type: 'number' }, ok: { type: 'boolean' },
        task_id: { type: 'string' },
        enforced: { type: 'boolean', description: 'Must be false on this surface — hook provenance cannot be asserted by a model-initiated call; true is rejected (ENFORCED_REQUIRES_HOOK)' },
        contract_version: { type: 'string', description: `Must equal ${CONTRACT_VERSION} if provided (fail-closed handshake)` }
      },
      required: ['task', 'task_class']
    }
  }
];

// --- Tool implementations ----------------------------------------------------

function toolRoute(args, ctx) {
  const decision = routeTask(
    args.task_class,
    typeof args.complexity === 'number' ? args.complexity : 1,
    typeof args.headroom_pct === 'number' ? args.headroom_pct : 100,
    { budgetDir: ctx.budgetDir, compassCalls: args.compass_calls === true }
  );
  return {
    ok: true,
    advisory: true,
    advisory_note: ADVISORY_NOTE,
    contract_version: CONTRACT_VERSION,
    decision
  };
}

function loadSkills(ctx) {
  const live = loadLive(ctx.budgetDir);
  if (!live.skillsOk) {
    return { ok: false, code: 'SKILLS_UNTRUSTED', detail: `live-skills.json unusable (${live.skills ? 'parse' : 'missing or bad perms (0600 required)'}) — read in place only, never copied` };
  }
  return { ok: true, skills: live.skills.skills || [], generated_at: live.skills.generated_at };
}

function toolSkillsList(args, ctx) {
  const s = loadSkills(ctx);
  if (!s.ok) return s;
  const q = typeof args.query === 'string' ? args.query.toLowerCase() : null;
  const out = [];
  for (const sk of s.skills) {
    if (!sk || !sk.name) continue;
    if (q) {
      const hay = `${sk.name} ${sk.title || ''} ${(sk.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push({ name: sk.name, title: sk.title || null, tags: sk.tags || [] });
    if (out.length >= 100) break; // bounded response
  }
  return { ok: true, count: out.length, generated_at: s.generated_at, skills: out };
}

function toolSkillsGet(args, ctx) {
  const s = loadSkills(ctx);
  if (!s.ok) return s;
  const sk = s.skills.find((x) => x && x.name === args.name);
  if (!sk) return { ok: false, code: 'SKILL_NOT_FOUND', detail: `no skill named ${JSON.stringify(args.name)} in the live snapshot` };
  return {
    ok: true,
    skill: {
      name: sk.name,
      title: sk.title || null,
      path: sk.path || null,
      kind: sk.kind || null,
      tags: sk.tags || [],
      text_excerpt: typeof sk.text_excerpt === 'string' ? sk.text_excerpt.slice(0, 500) : null
    },
    note: 'Read in place. Copying this snapshot into a host config dir breaks the 0600 guard and forks the library (R5).'
  };
}

function toolBudgetStatus(_args, ctx) {
  const checks = [];
  let baseline = null;
  try {
    baseline = JSON.parse(fs.readFileSync(path.join(ctx.budgetDir, 'baseline.json'), 'utf8'));
    checks.push({ name: 'baseline', ok: true });
  } catch (e) {
    checks.push({ name: 'baseline', ok: false, detail: String(e.message || e) });
  }

  // Ledger-derived EnMaaS-routed month-to-date (this is NOT provider billing).
  // Uses the streaming row reader — the live ledger contains at least one
  // pretty-printed multi-line entry that a naive line parser trips over.
  let ledgerMtd = 0;
  let ledgerRows = 0;
  const month = new Date().toISOString().slice(0, 7);
  const { readLedgerRows } = require('./contract.js');
  const ledger = readLedgerRows(ctx.ledgerPath);
  if (!ledger.ok && ledger.errors.length && /unreadable/.test(ledger.errors[0].problem || '')) {
    // Fresh install: no ledger yet is a normal state, not an error.
    checks.push({ name: 'ledger', ok: true, rows: 0, detail: 'not created yet — first ledger_append creates it (0600)' });
  } else {
    ledgerRows = ledger.rows.length;
    for (const r of ledger.rows) {
      if (typeof r.ts === 'string' && r.ts.startsWith(month) && typeof r.cost_usd === 'number') {
        ledgerMtd += r.cost_usd;
      }
    }
    checks.push({ name: 'ledger', ok: ledger.ok, rows: ledgerRows, detail: ledger.ok ? undefined : JSON.stringify(ledger.errors.slice(0, 3)) });
  }

  const limit = baseline ? parseFloat(baseline.total_monthly_limit_usd) : NaN;
  const thresholds = baseline && Array.isArray(baseline.offer_threshold_percent) ? baseline.offer_threshold_percent : [80, 90, 95];
  const registration = checkRegistration();

  return {
    ok: checks.every((c) => c.ok),
    contract_version: CONTRACT_VERSION,
    checks,
    budget: baseline ? {
      total_monthly_limit_usd: baseline.total_monthly_limit_usd,
      workforce_monthly_limit_usd: baseline.workforce_monthly_limit_usd,
      total_spent_usd: baseline.total_spent_usd,
      verification: baseline.verification || 'unknown',
      thresholds_pct: thresholds,
      threshold_amounts_usd: isFinite(limit) ? thresholds.map((p) => +(limit * p / 100).toFixed(2)) : null,
      classification: baseline.current_report_classification ? {
        level: baseline.current_report_classification.level,
        remaining_total_usd: baseline.current_report_classification.remaining_total_usd
      } : null
    } : null,
    meter_scope_note: 'The Gearbox meter sees EnMaaS-routed spend only. Host-side spend (a host running its own plan/subscription models) is invisible to it. Unknown != zero.',
    ledger_enmaas_routed_mtd_usd: +ledgerMtd.toFixed(6),
    ledger_mtd_basis: 'sum of cost_usd on ledger rows this month (EnMaaS-routed tasks only; not provider billing)',
    enmaas_registration: registration
  };
}

function toolVerify(_args, ctx) {
  const checks = [];
  const live = loadLive(ctx.budgetDir);
  checks.push({ name: 'budget_dir', ok: true, detail: ctx.budgetDir });
  checks.push({ name: 'live_catalog', ok: live.catalogOk, detail: live.catalogOk ? 'trusted (0600, not degraded)' : `untrusted: ${live.catalogError || 'unknown'} — router falls back to static matrix` });
  checks.push({ name: 'live_skills', ok: live.skillsOk, detail: live.skillsOk ? 'trusted (0600)' : 'missing or bad perms (0600 required)' });
  try {
    JSON.parse(fs.readFileSync(path.join(ctx.budgetDir, 'modes.json'), 'utf8'));
    checks.push({ name: 'modes', ok: true });
  } catch (e) {
    checks.push({ name: 'modes', ok: false, detail: String(e.message || e) });
  }
  // Ledger: exists or creatable; writable. Append-only surface.
  try {
    if (fs.existsSync(ctx.ledgerPath)) {
      fs.accessSync(ctx.ledgerPath, fs.constants.W_OK);
      checks.push({ name: 'ledger_writable', ok: true, detail: ctx.ledgerPath });
    } else {
      fs.accessSync(path.dirname(ctx.ledgerPath), fs.constants.W_OK);
      checks.push({ name: 'ledger_writable', ok: true, detail: `${ctx.ledgerPath} (will be created, 0600)` });
    }
  } catch (e) {
    checks.push({ name: 'ledger_writable', ok: false, detail: String(e.message || e) });
  }
  const clients = loadClients(ctx.clientsFile);
  checks.push({ name: 'client_allowlist', ok: clients.ok, detail: clients.ok ? `${Object.keys(clients.clients).length} clients: ${Object.keys(clients.clients).join(', ')}` : clients.error });
  if (ctx.client) {
    checks.push({ name: 'client_identity', ok: clients.ok && Object.prototype.hasOwnProperty.call(clients.clients, ctx.client), detail: ctx.client });
  } else {
    checks.push({ name: 'client_identity', ok: false, detail: 'GEARBOX_CLIENT not set — set it to your client id from contract/clients.json before ledger_append' });
  }
  const registration = checkRegistration();
  checks.push({ name: 'enmaas_registration', ok: registration.registered, detail: registration.registered ? `registered (${registration.source})` : `NOT registered — register at ${registration.register_url} before activating Gearbox` });
  checks.push({ name: 'contract_version', ok: true, detail: CONTRACT_VERSION });

  return {
    ok: checks.every((c) => c.ok),
    contract_version: CONTRACT_VERSION,
    ledger_schema_version: LEDGER_SCHEMA_VERSION,
    checks,
    enmaas_registration: registration,
    advisory_note: ADVISORY_NOTE
  };
}

function toolLedgerAppend(args, ctx) {
  // Unknown arguments are rejected, not silently dropped: the tool schema is
  // additionalProperties:false and we enforce it — a payload asserting fields
  // like canonical/mirror dies here, at the door.
  const toolDef = TOOLS.find((t) => t.name === 'gearbox.ledger_append');
  const allowedArgs = new Set(Object.keys(toolDef.inputSchema.properties));
  for (const k of Object.keys(args || {})) {
    if (!allowedArgs.has(k)) {
      return { ok: false, code: 'UNKNOWN_FIELD', detail: `argument "${k}" is not part of the ledger_append contract (mirror/canonical self-assertions are rejected)` };
    }
  }
  // Client identity: explicit arg wins, then env. Must be allowlisted.
  const client = args.client || ctx.client;
  if (!client) {
    return { ok: false, code: 'MISSING_CLIENT', detail: 'client identity required: pass "client" or set GEARBOX_CLIENT (must be in contract/clients.json)' };
  }
  // Fail-closed version handshake: a caller-supplied contract_version must
  // match ours exactly; we stamp the row with ours either way.
  if (args.contract_version !== undefined && args.contract_version !== CONTRACT_VERSION) {
    return { ok: false, code: 'CONTRACT_VERSION_MISMATCH', detail: `client speaks ${JSON.stringify(args.contract_version)}, server speaks ${CONTRACT_VERSION} — fail closed` };
  }
  const row = {
    ts: new Date().toISOString(),
    task: args.task,
    task_class: args.task_class,
    client,
    agent: args.agent !== undefined ? args.agent : undefined,
    contract_version: CONTRACT_VERSION,
    schema_version: LEDGER_SCHEMA_VERSION,
    model: args.model !== undefined ? args.model : undefined,
    provider: args.provider !== undefined ? args.provider : undefined,
    loe: args.loe !== undefined ? args.loe : undefined,
    cost_usd: args.cost_usd !== undefined ? args.cost_usd : null,
    cost_basis: args.cost_basis !== undefined ? args.cost_basis : 'unknown',
    latency_ms: args.latency_ms !== undefined ? args.latency_ms : null,
    ok: args.ok !== undefined ? args.ok : true,
    task_id: args.task_id !== undefined ? args.task_id : `gb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    // enforced passes through to validation: a caller asserting enforced:true
    // is REJECTED (ENFORCED_REQUIRES_HOOK) — hook provenance cannot be claimed
    // through the model-invoked path. We never silently rewrite a claim.
    enforced: args.enforced !== undefined ? args.enforced : false
  };
  for (const k of Object.keys(row)) {
    if (row[k] === undefined) delete row[k];
  }
  const v = validateRow(row, 'v2', ctx.clientsFile);
  if (!v.ok) {
    return { ok: false, code: v.code, detail: v.detail, hits: v.hits || undefined };
  }
  // Append-only, single file, 0600 on create.
  try {
    fs.mkdirSync(path.dirname(ctx.ledgerPath), { recursive: true });
    const isNew = !fs.existsSync(ctx.ledgerPath);
    fs.appendFileSync(ctx.ledgerPath, JSON.stringify(row) + '\n');
    if (isNew) { try { fs.chmodSync(ctx.ledgerPath, 0o600); } catch (e) { /* best effort */ } }
  } catch (e) {
    return { ok: false, code: 'LEDGER_WRITE_FAILED', detail: String(e.message || e) };
  }
  return { ok: true, ts: row.ts, task_id: row.task_id, client: row.client, enforced: row.enforced, ledger_path: ctx.ledgerPath, contract_version: CONTRACT_VERSION };
}

const TOOL_HANDLERS = {
  'gearbox.route': toolRoute,
  'gearbox.skills_list': toolSkillsList,
  'gearbox.skills_get': toolSkillsGet,
  'gearbox.budget_status': toolBudgetStatus,
  'gearbox.verify': toolVerify,
  'gearbox.ledger_append': toolLedgerAppend
};

/** Dispatch a tool call. Returns a result object (never throws). */
function callTool(name, args, ctx) {
  const handler = TOOL_HANDLERS[name];
  if (!handler) {
    return { ok: false, code: 'UNKNOWN_TOOL', detail: `no tool named ${JSON.stringify(name)} — Tier 2 spend (gearbox.delegate) is not offered (D4 undecided); catalog writes do not exist (Tier 0 is read-only)` };
  }
  try {
    return handler(args || {}, ctx);
  } catch (e) {
    return { ok: false, code: 'TOOL_ERROR', detail: String(e.message || e) };
  }
}

// --- JSON-RPC / MCP server ----------------------------------------------------

function toolResultToMcp(result) {
  if (result && result.ok === false) {
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result, isError: true };
  }
  return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
}

/**
 * Handle one JSON-RPC message. Returns the response object, or null for
 * notifications. Never throws.
 */
function handleMessage(msg, ctx) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const isNotification = msg.id === undefined || msg.id === null;
  const respond = (result, error) => {
    if (isNotification) return null;
    const resp = { jsonrpc: '2.0', id: msg.id };
    if (error) resp.error = error; else resp.result = result;
    return resp;
  };

  try {
    if (msg.method === 'initialize') {
      const requested = msg.params && typeof msg.params.protocolVersion === 'string' ? msg.params.protocolVersion : null;
      const protocolVersion = requested && KNOWN_PROTOCOL_VERSIONS.has(requested) ? requested : SUPPORTED_PROTOCOL_VERSION;
      return respond({
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        instructions: `Gearbox: model/LoE routing, Compass skills, budget status, and the shared ledger for the Gaia loop. Route results are ADVISORY in this host. Never put secrets in ledger task text. Contract ${CONTRACT_VERSION}; fail-closed on version mismatch.`
      });
    }
    if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') return null;
    if (msg.method === 'ping') return respond({});
    if (msg.method === 'tools/list') return respond({ tools: TOOLS });
    if (msg.method === 'tools/call') {
      const name = msg.params && msg.params.name;
      if (!TOOL_HANDLERS[name]) {
        return respond(null, { code: -32602, message: `Unknown tool: ${JSON.stringify(name)}` });
      }
      const result = callTool(name, (msg.params && msg.params.arguments) || {}, ctx);
      return respond(toolResultToMcp(result));
    }
    return respond(null, { code: -32601, message: `Method not found: ${JSON.stringify(msg.method)}` });
  } catch (e) {
    return respond(null, { code: -32603, message: 'Internal error' });
  }
}

/** Run the stdio server. Diagnostics to stderr only (stdout is the protocol). */
function serve(options) {
  const ctx = ctxFromOptions(options);
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => {
    const text = line.trim();
    if (!text) return;
    let msg = null;
    try {
      msg = JSON.parse(text);
    } catch (e) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
      return;
    }
    const resp = handleMessage(msg, ctx);
    if (resp) process.stdout.write(JSON.stringify(resp) + '\n');
  });
  process.stderr.write(`[${SERVER_NAME}] stdio MCP server up (contract ${CONTRACT_VERSION}, budget dir ${ctx.budgetDir})\n`);
}

// --- CLI ----------------------------------------------------------------------

function cliUsage() {
  const toolNames = TOOLS.map((t) => t.name).join('\n  ');
  process.stderr.write(`usage: node src/mcp.js                          # stdio MCP server
   or: node src/mcp.js tools                       # list tool names
   or: node src/mcp.js <tool> [--json '<args>'] [--client <id>]
                      [--budget-dir <dir>] [--ledger <path>] [--clients-file <f>]

tools:
  ${toolNames}

environment: GEARBOX_BUDGET_DIR, GEARBOX_LEDGER_PATH, GEARBOX_CLIENT,
             GEARBOX_CLIENTS_FILE (same variables the MCP server reads)
`);
}

function runCli(argv) {
  if (argv.length === 0 || argv[0] === 'serve') { serve({}); return; }
  if (argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') { cliUsage(); return; }
  if (argv[0] === 'tools') {
    process.stdout.write(JSON.stringify({ tools: TOOLS.map((t) => ({ name: t.name, description: t.description.split('.')[0] })) }, null, 2) + '\n');
    return;
  }
  const name = argv[0];
  let args = {};
  const options = {};
  for (let i = 1; i < argv.length; i += 2) {
    const flag = argv[i];
    const val = argv[i + 1];
    if (val === undefined) { process.stderr.write(`missing value for ${flag}\n`); process.exitCode = 2; return; }
    if (flag === '--json') args = JSON.parse(val);
    else if (flag === '--client') options.client = val;
    else if (flag === '--budget-dir') options.budgetDir = val;
    else if (flag === '--ledger') options.ledgerPath = val;
    else if (flag === '--clients-file') options.clientsFile = val;
    else { process.stderr.write(`unknown flag ${flag}\n`); process.exitCode = 2; return; }
  }
  if (!TOOL_HANDLERS[name]) {
    process.stderr.write(`unknown tool ${JSON.stringify(name)} — run: node src/mcp.js tools\n`);
    process.exitCode = 2;
    return;
  }
  const result = callTool(name, args, ctxFromOptions(options));
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result && result.ok === false) process.exitCode = 1;
}

module.exports = {
  TOOLS, TOOL_HANDLERS, callTool, handleMessage, serve,
  toolRoute, toolSkillsList, toolSkillsGet, toolBudgetStatus, toolVerify, toolLedgerAppend,
  ctxFromOptions, SUPPORTED_PROTOCOL_VERSION, SERVER_NAME, SERVER_VERSION
};

if (require.main === module) {
  runCli(process.argv.slice(2));
}
