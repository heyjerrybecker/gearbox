'use strict';

// Node >= 26 no longer expands directory arguments passed to `--test`;
// `node --test tests/` tries to load `tests` as a module instead. This
// index.js makes the directory resolvable so that invocation works, while
// bare `node --test` (glob auto-discovery) is unaffected. Every test file
// added under tests/ must be required here.
require('./ledger_stats.test.js');
