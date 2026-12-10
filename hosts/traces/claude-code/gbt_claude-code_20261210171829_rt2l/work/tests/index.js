'use strict';

// Entry point so `node --test tests/` resolves on Node 22, which does not
// expand a bare directory argument into its test files. Requiring the test
// modules registers their tests with the node:test runner.
require('./ledger_stats.test.js');
