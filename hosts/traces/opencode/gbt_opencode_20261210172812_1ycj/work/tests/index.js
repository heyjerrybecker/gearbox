'use strict';

// Directory entry point so `node --test tests/` works on Node versions whose
// test runner executes directory arguments as entry modules. CommonJS
// directory resolution finds this index.js; requiring the real test file
// below registers its node:test tests in the runner's child process.
require('./ledger_stats.test.js');
