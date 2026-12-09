'use strict';
/**
 * Tribble Bot Spawner engine — fleet provisioning for the Magic Onboarding.
 *
 * Implements the chain Jerry specced: the Main Orchestrator creates the Bot
 * Spawner, and the Bot Spawner creates every other agent — each with full
 * Directions + Workflow Protocol + Learning Loop rendered from templates.
 *
 * Provisioning modes (honest per hosts/README.md — live per-host installs
 * beyond Hermes are Worf-gated phases):
 *   - hermes mode (detected harness === 'hermes'): profile dirs under
 *     ~/.hermes/profiles (or GEARBOX_HERMES_PROFILE_ROOT). Missing profile ⇒
 *     `hermes profile create <id> --description ...` (credentials inherit
 *     from the launch profile per Hermes semantics); existing profile ⇒
 *     REUSE (never destructive — an existing SOUL.md is only rewritten with
 *     --refresh-souls).
 *   - staging mode (other harnesses, or --fleet-root): a per-host fleet pack
 *     written under the fleet root — SOUL.md per agent plus an import README
 *     pointing at hosts/README.md for the host's P1–P3 wiring phase.
 *
 * Reuse-before-create is the Tribble rule: an idle agent already in the pool
 * is always handed back before a new one is spawned.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const STAGE_A = Object.freeze(['scotty', 'tribble']); // Orchestrator creates the Bot Spawner
const FLEET_ORDER = Object.freeze([
  'scotty', 'tribble', 'kirk', 'iris', 'worf', 'obrien', 'uhura', 'data', 'scotty-cto',
]);

/** Render a template with team display names. {{key}} -> display name. */
function renderSoul(templateText, team) {
  let out = templateText;
  for (const [key, def] of Object.entries(team.defaults)) {
    out = out.split(`{{${key}}}`).join(def.display);
  }
  const leftover = out.match(/\{\{[a-z0-9-]+\}\}/i);
  if (leftover) {
    const err = new Error(`Template references unknown agent variable ${leftover[0]} — team.json drift`);
    err.code = 'TEMPLATE_VARIABLE_DRIFT';
    throw err;
  }
  return out;
}

function loadTeam(teamFile) {
  return JSON.parse(fs.readFileSync(teamFile, 'utf8'));
}

function loadTemplate(templatesDir, key) {
  const file = path.join(templatesDir, `${key}.SOUL.md.template`);
  if (!fs.existsSync(file)) {
    const err = new Error(`Missing template ${path.basename(file)} for fleet key "${key}"`);
    err.code = 'MISSING_TEMPLATE';
    throw err;
  }
  return fs.readFileSync(file, 'utf8');
}

function soulPath(dir) {
  return path.join(dir, 'SOUL.md');
}

function writeSoul(dir, text) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(soulPath(dir), text, 'utf8');
}

function descriptionFor(key, team) {
  const def = team.defaults[key];
  return `${def.display} — ${def.role} in the Gearbox fleet (skill default; gearbox/templates/${key}.SOUL.md.template is the source)`;
}

/** Provision ONE agent. Returns an action record. */
function provisionAgent({ key, team, templatesDir, mode,profilesRoot, fleetRoot, hermesBin, refreshSouls, by }) {
  const def = team.defaults[key];
  const soulText = renderSoul(loadTemplate(templatesDir, key), team);
  const base = {
    key, id: def.id, display: def.display, role: def.role, by,
    profileId: def.id,
  };

  if (mode === 'hermes') {
    const dir = path.join(profilesRoot, def.id);
    const exists = fs.existsSync(dir);
    if (exists && fs.existsSync(soulPath(dir)) && !refreshSouls) {
      return { ...base, action: 'reused', target: dir };
    }
    if (!exists) {
      const r = spawnSync(hermesBin, ['profile', 'create', def.id, '--description', descriptionFor(key, team)], {
        encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (r.status !== 0 || !fs.existsSync(dir)) {
        const errText = String((r.stderr || r.stdout || '')).split('\n')[0].slice(0, 200);
        return { ...base, action: 'create-failed', target: dir, error: `hermes profile create exited ${r.status}${errText ? `: ${errText}` : ''}` };
      }
    }
    const soulExists = fs.existsSync(soulPath(dir));
    const refresh = exists && soulExists && refreshSouls;
    if (!soulExists || refresh) {
      writeSoul(dir, soulText);
    }
    return { ...base, action: exists ? (refresh ? 'souls-refreshed' : 'soul-provisioned') : 'created', target: dir };
  }

  // staging mode: fleet pack
  const dir = path.join(fleetRoot, def.id);
  writeSoul(dir, soulText);
  return { ...base, action: 'staged', target: dir };
}

/**
 * Two-stage fleet provision.
 * Stage A — Main Orchestrator context creates the Bot Spawner (and the
 * Orchestrator's own profile first if missing).
 * Stage B — the Bot Spawner creates every remaining agent.
 */
function provisionFleet(opts) {
  const team = opts.team || loadTeam(opts.teamFile);
  const templatesDir = opts.templatesDir;
  const harness = opts.harness;
  const applyProfiles = opts.applyProfiles !== undefined
    ? opts.applyProfiles
    : (harness === 'hermes');
  const mode = applyProfiles ? 'hermes' : 'staging';
  const profilesRoot = opts.profilesRoot
    || process.env.GEARBOX_HERMES_PROFILE_ROOT
    || path.join(os.homedir(), '.hermes', 'profiles');
  const fleetRoot = opts.fleetRoot || path.join(os.homedir(), '.gearbox', 'fleet', harness || 'unknown');
  const hermesBin = opts.hermesBin || process.env.GEARBOX_HERMES_BIN || 'hermes';

  const agents = [];
  for (const key of FLEET_ORDER) {
    if (!team.defaults[key]) continue;
    const by = STAGE_A.includes(key) ? 'orchestrator' : 'tribble';
    agents.push(provisionAgent({
      key, team, templatesDir, mode, profilesRoot, fleetRoot, hermesBin,
      refreshSouls: Boolean(opts.refreshSouls), by,
    }));
  }

  // Stage README for staged packs (what to do per host — the live wiring is
  // the host's own Worf-gated phase; the pack carries the souls + routing).
  if (mode === 'staging') {
    const lines = [
      '# Gearbox Fleet Pack — staged for non-Hermes hosts',
      '',
      `Staged: ${new Date().toISOString()} for harness "${harness}" (client id from contract/clients.json).`,
      '',
      'Each subdirectory is one agent: its SOUL.md carries Direction + Workflow',
      'Protocol + Learning Loop. Wiring a live host config to these souls is the',
      `host's P1–P3 phase (see hosts/README.md — do not claim a host works before its`,
      'own install→verify→ledger loop has run there).',
      '',
      'Until then: use the MCP/CLI surface from any harness —',
      '  node src/mcp.js gearbox.verify',
      '  node src/mcp.js gearbox.route --json \'{"task_class":"pm_triage"}\'',
      '',
      'Agents:',
      '',
    ];
    for (const a of agents) lines.push(`- ${a.id}/ — ${a.display} (${a.role})`);
    fs.writeFileSync(path.join(fleetRoot, 'README.md'), lines.join('\n') + '\n', 'utf8');
  }

  const counts = {};
  for (const a of agents) counts[a.action] = (counts[a.action] || 0) + 1;
  const manifest = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    harness,
    mode,
    chain: `Main Orchestrator (${team.defaults.scotty.display}) creates Bot Spawner (${team.defaults.tribble.display}); Bot Spawner creates ${agents.filter((a) => a.by === 'tribble').length} remaining agents`,
    stage_a: agents.filter((a) => a.by === 'orchestrator').map((a) => a.action),
    stage_b: agents.filter((a) => a.by === 'tribble').map((a) => a.action),
    counts,
    agents,
  };

  if (opts.writeManifestTo) {
    fs.mkdirSync(path.dirname(opts.writeManifestTo), { recursive: true });
    fs.writeFileSync(opts.writeManifestTo, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
  return manifest;
}

module.exports = { provisionFleet, provisionAgent, renderSoul, loadTeam, loadTemplate, FLEET_ORDER, STAGE_A };
