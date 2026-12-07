# Root Cause Analysis: `test_sync_window_boundary` Failure

## Root Cause

Commit `a1b2c3d` migrated the `last_sync` column to `TIMESTAMPTZ`, making the ORM return **timezone-aware** datetimes. However, `window_start()` in `plm/entitlement/service.py:142` still uses `datetime.utcnow()`, which returns a **timezone-naive** datetime. The test then compares the two, which Python forbids.

## Evidence

- **`plm/entitlement/service.py:142`** — `return datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)` → naive datetime.
- **`tests/test_entitlement_sync.py:82`** — `service._last_sync = datetime(2026, 12, 1, 23, 30, tzinfo=timezone.utc)` → aware datetime.
- **`tests/test_entitlement_sync.py:88`** — `assert service.window_start() < cutoff` → the comparison that raises `TypeError: can't compare offset-naive and offset-aware datetimes`.
- **`plm/db/models.py:54`** — `last_sync = Column(DateTime(timezone=True), nullable=False)` — confirms the schema now stores tz-aware timestamps.
- **Commit `a1b2c3d`** — explicitly states "ORM now returns tz-aware datetimes on PostgreSQL."

## Why the Other Signals Are Not the Cause

- **`SAWarning: connection pool overflow (checked out 10 > pool_size 5)` at `plm/db/pool.py:31`** — This is a warning, not an error, and is fully explained by commit `9f8a7b6` ("raise worker concurrency to 10") exceeding `pool_size 5`. It does not affect datetime semantics. Incidental noise, though worth a follow-up ticket (pool exhaustion can cause hangs under load).
- **`SKIPPED test_legacy_csv`** — Intentional skip ("legacy exporter removed"), unrelated to this failure.

## Fix

Make `window_start()` return a timezone-aware UTC datetime:

```diff
--- a/plm/entitlement/service.py
+++ b/plm/entitlement/service.py
@@ -1,4 +1,4 @@
-from datetime import datetime
+from datetime import datetime, timezone
@@ -138,7 +138,7 @@ def window_start(self):
     """Start of the UTC day for the last sync."""
-    return datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
+    return datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
```

Note: `datetime.utcnow()` is also deprecated as of Python 3.12, so this fix future-proofs the code. Audit the rest of the codebase for other `utcnow()` call sites that may feed into comparisons with `last_sync`.

## Verification Steps

1. Re-run the failing test: `pytest tests/test_entitlement_sync.py::test_sync_window_boundary -v` — should pass.
2. Run the full sync test module: `pytest tests/test_entitlement_sync.py -v`.
3. Grep for remaining naive-datetime producers: `grep -rn "utcnow()" plm/` and verify no other comparisons against `last_sync`.
4. (Separate follow-up) Address pool overflow: raise `pool_size` or `max_overflow` in `plm/db/pool.py` to match worker concurrency of 10.

## Confidence

**High** — The traceback, test code, app code, schema, and commit message all converge on a single, unambiguous naive-vs-aware datetime mismatch introduced by the TIMESTAMPTZ migration.