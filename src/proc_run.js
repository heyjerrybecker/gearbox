'use strict';
/** Shared spawn-with-logging for factory adapters (no circular imports). */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function spawnLogged(cmd, args, opts) {
  const { cwd, env, timeoutMs, logFile, stdinText } = opts;
  const t0 = Date.now();
  return new Promise((resolve) => {
    const chunks = [];
    const errChunks = [];
    let killed = false;
    let child;
    try {
      child = spawn(cmd, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve({ status: 127, stdout: '', stderr: String(e), durationMs: 0, spawnError: String(e), timedOut: false });
    }
    const timer = setTimeout(() => {
      killed = true;
      try { child.kill('SIGTERM'); } catch (e) { /* already gone */ }
      setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* already gone */ } }, 5000);
    }, timeoutMs || 600000);
    let total = 0;
    child.stdout.on('data', (d) => {
      total += d.length; chunks.push(d);
      if (total > 50 * 1024 * 1024) { try { child.kill('SIGKILL'); killed = killed || true; } catch (e) { } }
    });
    child.stderr.on('data', (d) => { errChunks.push(d); });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ status: 127, stdout: Buffer.concat(chunks).toString('utf8'), stderr: String(e), durationMs: Date.now() - t0, spawnError: String(e), timedOut: false });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(chunks).toString('utf8');
      const stderr = Buffer.concat(errChunks).toString('utf8');
      try {
        fs.mkdirSync(path.dirname(logFile), { recursive: true });
        fs.writeFileSync(logFile, `# cmd: ${cmd} ${args.join(' ')}\n# cwd: ${cwd}\n# exit: ${code}${killed ? ' (TIMED OUT)' : ''}\n# duration_ms: ${Date.now() - t0}\n\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}\n`);
      } catch (e) { /* logs are best effort */ }
      resolve({ status: code, stdout, stderr, durationMs: Date.now() - t0, timedOut: killed, spawnError: null });
    });
    if (stdinText) { child.stdin.write(stdinText); child.stdin.end(); } else { child.stdin.end(); }
  });
}

module.exports = { spawnLogged };
