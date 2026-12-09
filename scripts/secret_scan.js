#!/usr/bin/env node
'use strict';
/**
 * Secret-pattern scanner (Worf round-1, t_3d70f5ae).
 *
 * Read-only sweep of a ledger (or any text file) against the contract's
 * SECRET_PATTERNS. Two passes:
 *   1. row-based, via the format-immune ledger reader (survives pretty-printed
 *      entries and concatenated values), reporting row index + field;
 *   2. raw-text, as a belt-and-suspenders sweep of the whole file.
 *
 * NEVER prints matched text — only locations and pattern names (no-secrets-in-
 * output invariant, same as the scrubber itself).
 *
 * Usage:  node scripts/secret_scan.js [file]
 *   default: ~/.hermes/workforce-budget/ledger.jsonl
 * Exit:   0 clean · 1 hits found · 2 file unreadable
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SECRET_PATTERNS, readLedgerRows } = require('../src/contract.js');

const file = process.argv[2] || path.join(os.homedir(), '.hermes', 'workforce-budget', 'ledger.jsonl');

if (!fs.existsSync(file)) {
  console.error(`unreadable: ${file}`);
  process.exit(2);
}

console.log(`file: ${file}`);
console.log(`patterns: ${SECRET_PATTERNS.length} families (${SECRET_PATTERNS.map((p) => p.name).join(', ')})`);

const read = readLedgerRows(file);
console.log(`rows parsed: ${read.rows.length}, reader errors: ${read.errors.length}`);

let hits = 0;
read.rows.forEach((row, i) => {
  for (const [k, v] of Object.entries(row)) {
    if (typeof v !== 'string') continue;
    for (const p of SECRET_PATTERNS) {
      if (p.re.test(v)) {
        hits += 1;
        console.log(`HIT row=${i} field=${k} pattern=${p.name} (text not printed)`);
      }
    }
  }
});

const raw = fs.readFileSync(file, 'utf8');
const rawHits = SECRET_PATTERNS.filter((p) => p.re.test(raw)).map((p) => p.name);
if (rawHits.length) {
  hits += rawHits.length;
  console.log(`RAW-TEXT HIT patterns: ${rawHits.join(', ')} (text not printed)`);
}

console.log(hits === 0
  ? `CLEAN: 0 hits across ${read.rows.length} rows + raw text`
  : `${hits} hit(s) — inspect manually; do not copy matched text into tickets`);
process.exit(hits === 0 ? 0 : 1);
