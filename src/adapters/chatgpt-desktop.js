'use strict';
/**
 * ChatGPT desktop adapter (P3) — macOS GUI app.
 *
 * HONEST BOUNDARY: the desktop app cannot be driven headlessly by the
 * factory. What IS true and wired: the app's Codex mode shares
 * `~/.codex/config.toml` with Codex CLI, so `codex mcp add gearbox` (the
 * Codex adapter's user-scope install) also surfaces the gearbox MCP server
 * in the desktop Codex surface. Chat mode calling a local STDIO tool remains
 * UNPROVEN (kirk-v2 P2 spike) and is explicitly out of scope.
 *
 * The factory therefore refuses autonomous sessions for this harness and
 * writes a human checklist instead. The host card stays DRAFT until a human
 * completes that checklist in the app — exactly the "no overclaim" rule.
 */
const fs = require('fs');
const path = require('path');

const ID = 'chatgpt-desktop';
const DISPLAY = 'ChatGPT desktop (macOS)';
const capabilities = { mcp_native: 'shared via ~/.codex/config.toml (Codex mode)', headless: false, hook_rows: false, enmaas_metered: 'machine-level (~/.codex/config.toml enmaas provider)', automation: 'GUI — human step required' };

function availability() {
  const app = '/Applications/ChatGPT.app';
  const shared = path.join(process.env.HOME || '', '.codex', 'config.toml');
  return {
    installed: fs.existsSync(app),
    detail: `${fs.existsSync(app) ? 'ChatGPT.app present' : 'ChatGPT.app missing'}; shares ~/.codex/config.toml (${fs.existsSync(shared) ? 'present' : 'absent'}) with Codex CLI`,
  };
}

function prepare({ jobDir }) {
  const wiringDir = path.join(jobDir, 'wiring');
  fs.mkdirSync(wiringDir, { recursive: true });
  fs.writeFileSync(path.join(wiringDir, 'HUMAN_CHECKLIST.md'), [
    '# ChatGPT desktop — human verification checklist (do this in the app)',
    '',
    'Precondition: the Codex adapter\'s user-scope install has run:',
    '  `codex mcp add gearbox --env GEARBOX_CLIENT=codex --env GEARBOX_BUDGET_DIR=$HOME/.hermes/workforce-budget -- node $HOME/gearbox/src/mcp.js`',
    '(the desktop app reads the same ~/.codex/config.toml for its Codex surface).',
    '',
    '1. Quit ChatGPT (Cmd-Q), reopen it.',
    '2. Start a NEW Codex chat in the app.',
    '3. Ask: "Call the gearbox MCP tool gearbox.verify and show me its checks."',
    '4. Expect: a result naming client identity codex, contract gearbox/0.1, enmaas registration registered.',
    '5. Then ask: "Call gearbox.ledger_append with task \'chatgpt desktop factory trace: codex-mode smoke\', task_class \'ops_summary\', task_id \'gbt_chatgpt-desktop_human_1\', cost_basis \'unknown\'."',
    '6. Confirm the row lands in ~/.hermes/workforce-budget/ledger.jsonl (grep gbt_chatgpt-desktop_human_1).',
    '',
    'Only after all six: `hosts/chatgpt-desktop.md` may flip from DRAFT to VERIFIED,',
    'with the date and your initials. Chat MODE (not Codex) is NOT claimed by this wiring.',
  ].join('\n') + '\n', 'utf8');
  return { ok: true, files: [path.join(wiringDir, 'HUMAN_CHECKLIST.md')], note: 'wiring is documentation; execution is a human step in the GUI' };
}

async function runSession() {
  return {
    ok: false, engine: 'chatgpt-desktop (GUI)', resultText: '',
    costObservation: { cost_usd: null, basis: 'unknown', source: 'n/a' },
    error: 'GUI harness — the factory does not drive ChatGPT.app; complete wiring/HUMAN_CHECKLIST.md in the app to verify',
  };
}

module.exports = { id: ID, display: DISPLAY, capabilities, availability, prepare, runSession };
