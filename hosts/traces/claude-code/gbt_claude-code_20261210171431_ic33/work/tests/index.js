'use strict';

// Entry point so `node --test tests/` works on Node 22, which resolves a
// directory argument as a module (tests/index.js) rather than globbing it.
require('./ledger_stats.test.js');
