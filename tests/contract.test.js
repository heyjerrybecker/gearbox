'use strict';
/**
 * Gearbox cross-platform contract tests — node --test, zero dependencies.
 *
 * P0 acceptance (kirk-v2 §6): the contract validates, and the listed negative
 * fixtures are REJECTED. Count of distinct negative cases below: 24 (>= 10;
 * 15 original + 9 Worf round-1 scrubber families, 2026-12-09).
 * Plus positive cases: golden v2 row, allowlist, v1-compat over the REAL
 * ledger (read-only — nothing here appends to any ledger).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  CONTRACT_VERSION, scrubTask, validateRow, clientAllowed, loadClients
} = require('../src/contract.js');

const CLIENTS_FILE = path.join(__dirname, '..', 'contract', 'clients.json');

/** A valid v2 row — every negative fixture mutates exactly one thing. */
function goldenRow(overrides = {}) {
  return {
    ts: '2026-12-09T12:00:00.000Z',
    task: 'triage_plm_backlog_item',
    task_class: 'pm_triage',
    client: 'brid',
    contract_version: CONTRACT_VERSION,
    schema_version: 'gearbox-ledger/0.1',
    model: 'rits/zai-org/glm-5-3',
    provider: 'enmaas-chat',
    loe: 'low',
    cost_usd: 0.0004,
    cost_basis: 'measured',
    latency_ms: 1200,
    ok: true,
    task_id: 'neg_fixture_base',
    enforced: false,
    ...overrides
  };
}

// --- positive -----------------------------------------------------------------

test('golden v2 row validates', () => {
  const v = validateRow(goldenRow(), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.ok, true, JSON.stringify(v));
});

test('row with unknown cost carries cost_basis unknown (unknown != zero)', () => {
  const v = validateRow(goldenRow({ cost_usd: null, cost_basis: 'unknown' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.ok, true, JSON.stringify(v));
});

test('client allowlist: brid/hermes/claude-code allowed, unknown refused', () => {
  assert.strictEqual(clientAllowed('brid', CLIENTS_FILE), true);
  assert.strictEqual(clientAllowed('hermes', CLIENTS_FILE), true);
  assert.strictEqual(clientAllowed('claude-code', CLIENTS_FILE), true);
  assert.strictEqual(clientAllowed('evil-host', CLIENTS_FILE), false);
  assert.strictEqual(clientAllowed('', CLIENTS_FILE), false);
  assert.strictEqual(clientAllowed(undefined, CLIENTS_FILE), false);
});

test('scrubber rejects without echoing the secret', () => {
  const s = scrubTask('call with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.abc123DEF456_tail');
  assert.strictEqual(s.ok, false);
  assert.strictEqual(s.code, 'SECRET_SHAPED');
  assert.ok(!JSON.stringify(s).includes('eyJhbGciOiJIUzI1NiJ9'), 'scrub result must not echo the secret');
});

test('v1-compat accepts the REAL ledger history (read-only)', { skip: !fs.existsSync(path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl')) }, () => {
  const real = path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl');
  const { readLedgerRows } = require('../src/contract.js');
  const read = readLedgerRows(real);
  assert.strictEqual(read.errors.length, 0, `reader must accept the real ledger: ${JSON.stringify(read.errors.slice(0, 3))}`);
  assert.ok(read.rows.length > 100, `expected the real ledger, got ${read.rows.length} rows`);
  let accepted = 0;
  const rejects = [];
  for (const row of read.rows) {
    const v = validateRow(row, 'v1-compat', CLIENTS_FILE);
    if (v.ok) accepted += 1; else rejects.push(v.code);
  }
  assert.strictEqual(rejects.length, 0, `history must stay readable: ${JSON.stringify(rejects.slice(0, 5))}`);
  assert.strictEqual(accepted, read.rows.length);
});

// --- negative fixtures (kirk-v2 P0 acceptance, >= 10) ---------------------------

test('N1: secret-shaped string in task (Bearer) is rejected', () => {
  const v = validateRow(goldenRow({ task: 'route with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sigsigsig123' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N2: bare bearer-token-shaped string (JWT) is rejected', () => {
  const v = validateRow(goldenRow({ task: 'token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N3: unknown contract version is rejected (fail closed)', () => {
  const v = validateRow(goldenRow({ contract_version: 'gearbox/9.9' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'CONTRACT_VERSION_MISMATCH');
});

test('N4: missing client is rejected', () => {
  const { client, ...noClient } = goldenRow();
  const v = validateRow(noClient, 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'MISSING_CLIENT');
});

test('N5: missing/null cost without cost_basis:unknown is rejected', () => {
  const { cost_basis, ...noBasis } = goldenRow({ cost_usd: null });
  const v = validateRow(noBasis, 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'COST_BASIS_REQUIRED');
  const v2 = validateRow(goldenRow({ cost_usd: null, cost_basis: 'measured' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v2.code, 'COST_BASIS_REQUIRED');
});

test('N6: catalog write attempt is refused — no such tool exists', () => {
  const { callTool } = require('../src/mcp.js');
  const r = callTool('gearbox.catalog_write', { models: {} }, { budgetDir: '/nonexistent', ledgerPath: '/nonexistent', client: 'brid' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'UNKNOWN_TOOL');
  const r2 = callTool('gearbox.delegate', { task: 'x' }, { budgetDir: '/nonexistent', ledgerPath: '/nonexistent', client: 'brid' });
  assert.strictEqual(r2.code, 'UNKNOWN_TOOL', 'Tier 2 delegate must not exist (D4 undecided)');
});

test('N7: snapshot with wrong perms is untrusted (0600 guard, read in place)', () => {
  const { loadLive } = require('../src/router.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-contract-'));
  fs.writeFileSync(path.join(dir, 'live-catalog.json'), JSON.stringify({ degraded: false, models: {} }));
  fs.chmodSync(path.join(dir, 'live-catalog.json'), 0o644); // copied snapshot => wrong mode
  const live = loadLive(dir);
  assert.strictEqual(live.catalogOk, false, 'a non-0600 snapshot must not be trusted');
  assert.match(live.catalogError, /perms/);
});

test('N8: mirror claiming to be canonical is rejected (unknown field)', () => {
  const v = validateRow(goldenRow({ canonical: true, source: 'mirror' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'UNKNOWN_FIELD');
});

test('N9: ledger row from a client not in the allowlist is rejected', () => {
  const v = validateRow(goldenRow({ client: 'evil-host' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'CLIENT_NOT_ALLOWED');
});

test('N10: enforced:true with no hook provenance is rejected', () => {
  const v = validateRow(goldenRow({ enforced: true }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'ENFORCED_REQUIRES_HOOK');
});

test('N11: GitLab PAT in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'fetch with glpat-AbCdEfGh12345678901234' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N12: private key block in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'key -----BEGIN RSA PRIVATE KEY----- MIIEow...' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N13: OpenAI-style key in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'use sk-proj-abcdefghijklmnopqrst1234 for this' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N14: env-style key assignment in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'ran with ENMAAS_API_KEY=deadbeef1234567890' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N15: task over 280 chars is rejected (no host conversation text)', () => {
  const v = validateRow(goldenRow({ task: 'x'.repeat(281) }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'TASK_TOO_LONG');
});

// --- Worf round-1 scrubber families (stack-relevant, 2026-12-09) ----------------
// Payloads are synthetic fakes. N17 deliberately carries a '+' in the tail so
// the original openai_key class (\bsk-[A-Za-z0-9_-]{16,}) cannot catch it —
// only anthropic_key does. N19 uses a truncated xoxe- paste (tail < 10) so only
// slack_new_style catches it.

test('N16: Google/Vertex API key (AIza…) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'vertex call with AIzaSyB1234567890abcdefghijklmnopqrstuv' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N17: Anthropic key (sk-ant-…) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'use sk-ant-api03-AbC+Def0Ghi1Jkl2Mno3Pqr4Stu5 for this' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N18: Stripe live/test secret key (sk_live_/sk_test_) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'charge via sk_live_A1b2C3d4E5f6G7h8I9j0K1l2 gateway' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
  const v2 = validateRow(goldenRow({ task: 'charge via sk_test_A1b2C3d4E5f6G7h8I9j0K1l2 gateway' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v2.code, 'SECRET_SHAPED');
});

test('N19: Slack new-style truncated token (xoxe-…) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'notify xoxe-1-partial token' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N20: npm token (npm_…) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'publish with npm_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N21: HuggingFace token (hf_…) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'model pull hf_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N22: SendGrid key (SG.a.b) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'mail via SG.A1b2C3d4E5f6G7h8I9j0K1.A2b3C4d5E6f7G8h9I0j1K2l3M4n5O6p7Q8r9S0t1u2' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N23: Twilio API key SID (SK…32 hex) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'sms via SK0123456789abcdef0123456789abcdef' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N24: GitLab feed token (glft-…) in task is rejected', () => {
  const v = validateRow(goldenRow({ task: 'feed fetch glft-A1b2C3d4E5f6G7h8I9j0K1l2' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'SECRET_SHAPED');
});

test('N-extra: bad cost_basis value is rejected', () => {
  const v = validateRow(goldenRow({ cost_basis: 'guessed' }), 'v2', CLIENTS_FILE);
  assert.strictEqual(v.code, 'BAD_COST_BASIS');
});

// --- allowlist file integrity ---------------------------------------------------

test('shipped clients.json is well-formed and carries the contract version', () => {
  const { ok, clients, contractVersion } = loadClients(CLIENTS_FILE);
  assert.strictEqual(ok, true);
  assert.strictEqual(contractVersion, CONTRACT_VERSION);
  for (const id of ['hermes', 'claude-code', 'codex', 'chatgpt-desktop', 'pi', 'opencode', 'goose', 'brid']) {
    assert.ok(clients[id], `expected client ${id}`);
    assert.ok(typeof clients[id].verified === 'string' && clients[id].verified.length > 0, `${id} must carry a verified note (honesty metadata)`);
  }
});
