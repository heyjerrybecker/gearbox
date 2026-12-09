'use strict';
/**
 * Gearbox Cross-Platform Contract v0.1 (P0 of docs/gearbox-cross-platform-plan.kirk-v2.md)
 *
 * One contract, four homes (Hermes native + any MCP-capable or CLI-capable host).
 * This module is the single source of truth for:
 *   - CONTRACT_VERSION and the fail-closed version handshake
 *   - the client allowlist (contract/clients.json, overridable via GEARBOX_CLIENTS_FILE)
 *   - the secret scrubber that gates every ledger append
 *   - ledger v2 row validation (additive over v1; history stays readable)
 *
 * Invariants (Worf-reviewed tiering, kirk-v2 §3):
 *   - Fail closed: unknown contract version, unknown client, unknown fields,
 *     secret-shaped task text, or enforced:true without hook provenance => reject.
 *   - Unknown != zero: a row without a measured cost must carry cost_basis:"unknown".
 *   - No secrets in logs: the scrubber rejects, it never redacts-and-writes, and
 *     this module never reads, returns, or logs key material.
 *   - History is preserved: v1 rows (no client/contract_version) validate in
 *     "v1-compat" mode. Nothing rewrites existing ledger lines.
 *
 * Zero dependencies — same convention as src/router.js.
 */
const fs = require('fs');
const path = require('path');

const CONTRACT_VERSION = 'gearbox/0.1';
const LEDGER_SCHEMA_VERSION = 'gearbox-ledger/0.1';

const DEFAULT_CLIENTS_FILE = path.join(__dirname, '..', 'contract', 'clients.json');

// Fields a v2 ledger append may carry. Everything else is rejected — this is
// what makes "a mirror claiming to be canonical" (kirk-v2 P0 fixture) fail.
const V2_ALLOWED_FIELDS = new Set([
  'ts', 'task', 'task_class', 'client', 'agent', 'contract_version',
  'schema_version', 'model', 'provider', 'loe', 'reason', 'skills_checked',
  'skills_used', 'routing_latency_ms', 'cost_usd', 'cost_basis',
  'latency_ms', 'ok', 'error', 'task_id', 'enforced'
]);

const COST_BASIS_VALUES = new Set(['measured', 'estimated', 'unknown']);
const TASK_MAX_CHARS = 280; // task is a short label, never host conversation text

/**
 * Secret-shaped patterns. Match => the append is REJECTED outright (fail
 * closed). Deliberately broad on token families we actually handle at Red Hat
 * (EnMaaS keys, GitLab PATs, SSO JWTs) plus the common public shapes.
 *
 * Worf round-1 widening (2026-12-09): families live in our stack that the
 * original 10 missed — Google/Vertex `AIza`, Anthropic `sk-ant-` (base64 tails
 * with +/= broke the openai_key class), Stripe `sk_live_`/`sk_test_` (underscore,
 * not hyphen), Slack new-style `xoxe-`, npm `npm_`, HuggingFace `hf_`, SendGrid
 * `SG.a.b`, Twilio `SK…`, GitLab feed/runner/deploy/CI/org tokens. Prefixes
 * unique to a secret family (sk-ant-, xoxe-, glXX-) match prefix-only so a
 * truncated paste still fails closed; prefixes that can occur in prose (npm_,
 * hf_, SG., sk_live_) require a realistic tail to avoid false-positive
 * rejection of legitimate labels.
 *
 * Scope note (accepted residual): unlabeled opaque/base64 blobs with no
 * recognizable family prefix are inherently out of scope for a 280-char
 * task-label scrubber. That residual is accepted because `task` is a short
 * routing label, never host conversation text.
 */
const SECRET_PATTERNS = [
  { name: 'bearer_token', re: /\bbearer\s+[A-Za-z0-9._~+/=-]{16,}/i },
  { name: 'jwt', re: /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/ },
  { name: 'openai_key', re: /\bsk-[A-Za-z0-9_-]{16,}/ },
  { name: 'anthropic_key', re: /\bsk-ant-/ },
  { name: 'google_key', re: /\bAIza[0-9A-Za-z_-]{30,}/ },
  { name: 'stripe_key', re: /\b[psr]k_(live|test)_[A-Za-z0-9]{16,}/ },
  { name: 'gitlab_pat', re: /\bglpat-[A-Za-z0-9_-]{16,}/ },
  { name: 'gitlab_token', re: /\bgl(rt|ft|dt|cbt|soat)-[A-Za-z0-9_-]{8,}/ },
  { name: 'github_pat', re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/ },
  { name: 'slack_token', re: /\bxox[baprscde]-[A-Za-z0-9.-]{10,}/ },
  { name: 'slack_new_style', re: /\bxoxe-/ },
  { name: 'npm_token', re: /\bnpm_[A-Za-z0-9]{20,}/ },
  { name: 'huggingface_token', re: /\bhf_[A-Za-z0-9]{20,}/ },
  { name: 'sendgrid_key', re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/ },
  { name: 'twilio_key', re: /\bSK[0-9a-fA-F]{32}\b/ },
  { name: 'aws_key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'private_key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'env_key_assignment', re: /\b(ENMAAS[A-Z_]*KEY|ENMAAS_KEY|API_?KEY|SECRET|PASSWORD|TOKEN)\s*[=:]\s*["']?[A-Za-z0-9._~+/=-]{12,}/i },
  { name: 'basic_auth_url', re: /https?:\/\/[A-Za-z0-9._%-]+:[A-Za-z0-9._%-]{8,}@/ }
];

/** Load the client allowlist. Returns {ok, clients:{id:{...}}, error}. */
function loadClients(clientsFile) {
  const file = clientsFile || process.env.GEARBOX_CLIENTS_FILE || DEFAULT_CLIENTS_FILE;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || !data.clients) {
      return { ok: false, clients: {}, error: `clients file malformed: ${path.basename(file)}` };
    }
    return { ok: true, clients: data.clients, contractVersion: data.contract_version };
  } catch (e) {
    return { ok: false, clients: {}, error: `clients file unreadable: ${String(e.message || e)}` };
  }
}

/** True iff clientId is in the allowlist. Unknown/missing => false (fail closed). */
function clientAllowed(clientId, clientsFile) {
  if (typeof clientId !== 'string' || !clientId) return false;
  const { ok, clients } = loadClients(clientsFile);
  if (!ok) return false;
  return Object.prototype.hasOwnProperty.call(clients, clientId);
}

/**
 * Scrub a proposed ledger `task` value. Returns {ok:true, value} or
 * {ok:false, code:'SECRET_SHAPED', hits:[pattern names]}. Never returns the
 * offending text onward — callers must not log `hits` with context.
 */
function scrubTask(task) {
  if (typeof task !== 'string') return { ok: false, code: 'TASK_NOT_STRING', hits: [] };
  const t = task.trim();
  if (!t) return { ok: false, code: 'TASK_EMPTY', hits: [] };
  if (t.length > TASK_MAX_CHARS) return { ok: false, code: 'TASK_TOO_LONG', hits: [`max ${TASK_MAX_CHARS} chars, got ${t.length}`] };
  const hits = [];
  for (const p of SECRET_PATTERNS) {
    if (p.re.test(t)) hits.push(p.name);
  }
  if (hits.length) return { ok: false, code: 'SECRET_SHAPED', hits };
  return { ok: true, value: t };
}

/**
 * Read ledger rows from a file. The live ledger's history contains:
 *   - one-JSON-per-line rows (the norm),
 *   - at least one pretty-printed multi-line entry (lines 72-94),
 *   - at least one line with two JSON values concatenated without a newline.
 * History is history — the reader must accept all of it. This scanner walks
 * top-level JSON values with a string/escape/depth state machine, so it is
 * immune to line formatting. Returns {ok, rows, errors:[{line, problem}]}.
 * Never throws. A value that is not a JSON object is an error, not a row.
 */
function readLedgerRows(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return { ok: false, rows: [], errors: [{ problem: `unreadable: ${String(e.message || e)}` }] };
  }
  const rows = [];
  const errors = [];
  const lineAt = (pos) => text.slice(0, pos).split('\n').length;
  let i = 0;
  const n = text.length;
  const MAX_VALUE_BYTES = 2 * 1024 * 1024; // a single ledger value larger than this is not history, it's an attack
  while (i < n) {
    while (i < n && /\s/.test(text[i])) i += 1;
    if (i >= n) break;
    const start = i;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let closed = false;
    for (; i < n; i += 1) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{' || c === '[') { depth += 1; continue; }
      if (c === '}' || c === ']') {
        depth -= 1;
        if (depth === 0) { i += 1; closed = true; break; }
        if (depth < 0) break; // stray closer — let JSON.parse report it
      }
    }
    const chunk = text.slice(start, i);
    if (!closed) {
      errors.push({ line: lineAt(start), problem: `truncated JSON value (${chunk.length} bytes at EOF)` });
      break;
    }
    if (chunk.length > MAX_VALUE_BYTES) {
      errors.push({ line: lineAt(start), problem: `value exceeds ${MAX_VALUE_BYTES} bytes` });
      continue;
    }
    try {
      const obj = JSON.parse(chunk);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) rows.push(obj);
      else errors.push({ line: lineAt(start), problem: 'not a JSON object' });
    } catch (e) {
      errors.push({ line: lineAt(start), problem: String(e.message || e) });
    }
  }
  return { ok: errors.length === 0, rows, errors };
}

/**
 * Validate a ledger row for append.
 *
 * mode 'v2' (strict — the only mode that may APPEND):
 *   required: task (scrubbed), task_class, client (allowlisted),
 *             contract_version === CONTRACT_VERSION
 *   enforced: must be false on this path — hook provenance cannot be asserted
 *             through the contract API; only src/delegation_hook.js (which
 *             calls validateRow with mode 'v2-hook') may write enforced:true.
 *   cost:     cost_usd present (number) => cost_basis must be 'measured'|'estimated';
 *             cost_usd absent/null => cost_basis must be 'unknown' (unknown != zero).
 *   unknown fields => rejected (mirror/canonical self-assertion dies here).
 *
 * mode 'v1-compat' (history reader — never appends):
 *   accepts the pre-contract rows already in ledger.jsonl. Only structural
 *   sanity is checked so existing history stays readable forever.
 *
 * Returns {ok:true, row} or {ok:false, code, detail}.
 */
function validateRow(row, mode, clientsFile) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return { ok: false, code: 'ROW_NOT_OBJECT', detail: 'ledger row must be a JSON object' };
  }

  if (mode === 'v1-compat') {
    // History is history: any JSON object row from the pre-contract ledger is
    // accepted. Nothing here may reject or rewrite what already happened.
    return { ok: true, row };
  }

  // --- strict v2 -----------------------------------------------------------
  if (row.contract_version !== CONTRACT_VERSION) {
    return { ok: false, code: 'CONTRACT_VERSION_MISMATCH', detail: `expected ${CONTRACT_VERSION}, got ${JSON.stringify(row.contract_version)}` };
  }
  for (const k of Object.keys(row)) {
    if (!V2_ALLOWED_FIELDS.has(k)) {
      return { ok: false, code: 'UNKNOWN_FIELD', detail: `field "${k}" is not part of contract v0.1 (mirror/canonical self-assertions are rejected)` };
    }
  }
  const task = scrubTask(row.task);
  if (!task.ok) return { ok: false, code: task.code, detail: 'task rejected by scrubber', hits: task.hits };
  if (typeof row.task_class !== 'string' || !row.task_class) {
    return { ok: false, code: 'MISSING_TASK_CLASS', detail: 'task_class is required' };
  }
  if (row.client === undefined || row.client === null || typeof row.client !== 'string' || !row.client) {
    return { ok: false, code: 'MISSING_CLIENT', detail: 'client is required (contract/clients.json allowlist)' };
  }
  if (!clientAllowed(row.client, clientsFile)) {
    return { ok: false, code: 'CLIENT_NOT_ALLOWED', detail: `client ${JSON.stringify(row.client)} is not in the allowlist (contract/clients.json)` };
  }
  if (row.enforced !== undefined && row.enforced !== false && mode !== 'v2-hook') {
    return { ok: false, code: 'ENFORCED_REQUIRES_HOOK', detail: 'enforced:true requires hook provenance; the contract API cannot assert it' };
  }
  // cost_basis: value validity first, then the presence pairing.
  if (row.cost_basis !== undefined && !COST_BASIS_VALUES.has(row.cost_basis)) {
    return { ok: false, code: 'BAD_COST_BASIS', detail: `cost_basis must be one of ${[...COST_BASIS_VALUES].join('|')}` };
  }
  const hasCost = row.cost_usd !== undefined && row.cost_usd !== null;
  if (hasCost) {
    if (typeof row.cost_usd !== 'number' || !isFinite(row.cost_usd) || row.cost_usd < 0) {
      return { ok: false, code: 'BAD_COST', detail: 'cost_usd must be a non-negative number' };
    }
    if (row.cost_basis !== 'measured' && row.cost_basis !== 'estimated') {
      return { ok: false, code: 'COST_BASIS_REQUIRED', detail: 'cost_usd present requires cost_basis "measured" or "estimated"' };
    }
  } else if (row.cost_basis !== 'unknown') {
    return { ok: false, code: 'COST_BASIS_REQUIRED', detail: 'missing/null cost_usd requires cost_basis "unknown" (unknown != zero)' };
  }
  return { ok: true, row };
}

module.exports = {
  CONTRACT_VERSION,
  LEDGER_SCHEMA_VERSION,
  TASK_MAX_CHARS,
  SECRET_PATTERNS,
  loadClients,
  clientAllowed,
  scrubTask,
  validateRow,
  readLedgerRows
};
