'use strict';
/**
 * Adapter registry — one entry per contract/clients.json harness that the
 * factory can drive. Availability is checked live (binary presence), never
 * asserted. A harness without an adapter (e.g. hermes, brid) is simply not
 * factory-drivable from here — its Gaia loop is native.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ORDER = Object.freeze(['claude-code', 'codex', 'pi', 'opencode', 'goose', 'chatgpt-desktop']);
const DIR = __dirname;

function ids() { return ORDER.slice(); }

function get(id) {
  if (!ORDER.includes(id)) return null;
  try {
    return require(`./${id}.js`);
  } catch (e) {
    return null;
  }
}

/** Binary presence — evidence only, no version claims. */
function whichBin(bin) {
  try {
    const r = spawnSync('which', [bin], { encoding: 'utf8', timeout: 5000 });
    if (r.status === 0 && r.stdout && r.stdout.trim()) return r.stdout.trim();
  } catch (e) { /* fall through */ }
  const direct = path.join('/opt/homebrew/bin', bin);
  if (fs.existsSync(direct)) return direct;
  const local = path.join(process.env.HOME || '', '.local', 'bin', bin);
  if (fs.existsSync(local)) return local;
  return null;
}

module.exports = { ids, get, whichBin };
