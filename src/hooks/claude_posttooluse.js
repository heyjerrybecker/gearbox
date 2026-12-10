'use strict';
/**
 * Claude Code PostToolUse → gearbox ledger hook (P1).
 *
 * Called by Claude Code's hook machinery (project-scope work/.claude/
 * settings.json) with one JSON object on stdin:
 *   { session_id, transcript_path, tool_name, tool_input: { file_path, ... } }
 *
 * Writes ONE enforced:true v2-hook row per file write — hook provenance is
 * exactly what `enforced:true` means in the gearbox contract. The task label
 * carries only the written file's BASENAME (never the content, never user
 * prompt text) and passes the scrubber; a secret-shaped name rejects the
 * label but never kills the session. This script always exits 0 — a ledger
 * problem must not break the worker's session.
 *
 * Env (provided by the factory spawn): GEARBOX_BUDGET_DIR, GEARBOX_LEDGER_PATH,
 * GEARBOX_TRACE_ID. Client is always claude-code (this hook only runs there).
 */
const fs = require('fs');
const path = require('path');
const { CONTRACT_VERSION, LEDGER_SCHEMA_VERSION, scrubTask, validateRow } = require('../contract.js');

const CLIENT = 'claude-code';

function main() {
  let stdin = '';
  try {
    stdin = fs.readFileSync(0, 'utf8'); // fd 0 — hooks receive payload on stdin
  } catch (e) {
    process.exit(0);
  }
  let payload = null;
  try { payload = JSON.parse(stdin); } catch (e) { process.exit(0); }

  const file = payload && payload.tool_input && typeof payload.tool_input.file_path === 'string'
    ? path.basename(payload.tool_input.file_path)
    : null;
  const traceId = process.env.GEARBOX_TRACE_ID || `hook_${Date.now()}`;
  const taskId = `${traceId}_posttooluse_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const label = `claude code worker file write: ${file || 'unknown'}`;

  const scrubbed = scrubTask(label);
  const safeTask = scrubbed.ok ? scrubbed.value : `[scrubbed:${scrubbed.code}]`;
  const budgetDir = process.env.GEARBOX_BUDGET_DIR || path.join(process.env.HOME || '', '.hermes', 'workforce-budget');
  const ledgerPath = process.env.GEARBOX_LEDGER_PATH || path.join(budgetDir, 'ledger.jsonl');

  const row = {
    ts: new Date().toISOString(),
    task_id: taskId,
    task_class: 'ops_summary',
    task: safeTask,
    client: CLIENT,
    agent: 'hook:posttooluse',
    contract_version: CONTRACT_VERSION,
    schema_version: LEDGER_SCHEMA_VERSION,
    enforced: true,
    cost_usd: null,
    cost_basis: 'unknown',
    ok: true,
  };
  const v = validateRow(row, 'v2-hook');
  try {
    if (v.ok) {
      fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
      fs.appendFileSync(ledgerPath, JSON.stringify(row) + '\n');
    }
  } catch (e) { /* never break the session for a ledger problem */ }
  process.exit(0);
}

main();
