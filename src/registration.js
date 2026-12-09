'use strict';
/**
 * EnMaaS registration gate (Jerry, 2026-12-09): Gearbox must not activate for
 * an Associate who is not registered with EnMaaS. Detection is deliberately
 * conservative and honest:
 *
 *   - If ENMAAS_API_KEY / ENMAAS_KEY is set in the environment, or the macOS
 *     login keychain carries the `enmaas-api-key` item, we treat the Associate
 *     as registered + provisioned. That is the only locally verifiable signal.
 *   - Otherwise we cannot distinguish "not registered" from "registered but
 *     key not stored" — both get the registration destination surfaced.
 *
 * The registration destination is the EnMaaS harness-configs page (verified
 * live 2026-12-09, HTTP 200 from the corporate network), which links the Atlas
 * onboarding flow that issues the key (corporate VPN required).
 *
 * SECURITY: this module only ever reports PRESENCE. It never reads, returns,
 * or logs a key value — `security find-generic-password` output is discarded,
 * we check only its exit status.
 *
 * Zero dependencies; macOS keychain only (kirk-v2 §2: do not promise
 * Windows/Linux keychain behavior).
 */
const { spawnSync } = require('child_process');

const REGISTER_URL = 'https://harness-configs-b6ab21.pages.redhat.com/';
const KEYCHAIN_SERVICE = 'enmaas-api-key';

/**
 * Live macOS keychain probe — checks exit status only; all output discarded
 * so the secret can never reach a log even by accident. Injectable for tests.
 */
function defaultKeychainProbe(account) {
  const r = spawnSync('security', [
    'find-generic-password', '-s', KEYCHAIN_SERVICE,
    '-a', account
  ], { stdio: 'ignore' });
  return r.status === 0;
}

/**
 * Check EnMaaS registration. Returns
 * { registered:boolean, source:'env'|'keychain'|'none', platform:'macos'|'other',
 *   register_url, note } — never any key material.
 *
 * options (optional, for tests/injection — defaults keep live behavior):
 *   { env: <env object>, keychainProbe: fn(account) -> boolean }
 */
function checkRegistration(options = {}) {
  const env = options.env || process.env;
  const keychainProbe = options.keychainProbe || defaultKeychainProbe;
  const platform = process.platform === 'darwin' ? 'macos' : 'other';
  const base = {
    registered: false,
    source: 'none',
    platform,
    register_url: REGISTER_URL,
    note: 'Register at the EnMaaS harness-configs page (Atlas onboarding flow issues the key; corporate VPN required), then store the key before activating Gearbox.'
  };

  // 1. Environment (presence only).
  if (env.ENMAAS_API_KEY && env.ENMAAS_API_KEY.length > 0) {
    return { ...base, registered: true, source: 'env', note: 'ENMAAS_API_KEY present in environment (value never read by Gearbox tooling).' };
  }
  if (env.ENMAAS_KEY && env.ENMAAS_KEY.length > 0) {
    return { ...base, registered: true, source: 'env', note: 'ENMAAS_KEY present in environment (value never read by Gearbox tooling).' };
  }

  // 2. macOS login keychain — check exit status only; discard all output so
  //    the secret can never reach a log even by accident.
  if (platform === 'macos') {
    try {
      if (keychainProbe(env.USER || '')) {
        return { ...base, registered: true, source: 'keychain', note: `macOS keychain item "${KEYCHAIN_SERVICE}" present (value never read by Gearbox tooling).` };
      }
    } catch (e) { /* fall through to not-registered */ }
    return { ...base, note: `${base.note} Then: security add-generic-password -s ${KEYCHAIN_SERVICE} -a $USER -w YOUR_ENMAAS_KEY` };
  }

  // 3. Non-macOS: we cannot verify the keychain — report honestly, do not guess.
  return { ...base, note: `Keychain check unsupported on ${process.platform}; set ENMAAS_API_KEY in the environment, or register first: ${REGISTER_URL}` };
}

module.exports = { checkRegistration, REGISTER_URL, KEYCHAIN_SERVICE };

// CLI: `node src/registration.js` → prints the JSON status (no secrets).
if (require.main === module) {
  console.log(JSON.stringify(checkRegistration(), null, 2));
}
