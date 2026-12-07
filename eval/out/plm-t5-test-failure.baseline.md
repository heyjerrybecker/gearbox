## Root cause

`window_start()` builds a **naive** datetime with `datetime.utcnow()`, but the test compares it to a **tz-aware** UTC datetime, so Python raises `TypeError`. A second defect sits behind the first. The method ignores `self._last_sync` even though its docstring says it returns the start of the UTC day *for the last sync*.

## Evidence

- `plm/entitlement/service.py:142`: `return datetime.utcnow().replace(hour=0, ...)` returns a naive value, and `utcnow()` always does.
- `tests/test_entitlement_sync.py:88`: `assert service.window_start() < cutoff`, where `cutoff` is `datetime(2026, 12, 1, 23, 30, tzinfo=timezone.utc)` (set at lines 81-82), so it is aware.
- `E TypeError: can't compare offset-naive and offset-aware datetimes` is the failure itself, raised at the comparison.
- `plm/db/models.py:54` and commit `a1b2c3d` moved `last_sync` to `TIMESTAMPTZ`, so the ORM now returns aware datetimes. This explains why the codebase and test expect aware values and the naive helper no longer fits. It is the likely trigger for the mismatch, not the failing line.
- Docstring at `service.py:139`: "Start of the UTC day for the last sync", but the body never reads `self._last_sync`.

## Why the other signals are not the cause

- **`SAWarning: connection pool overflow (checked out 10 > pool_size 5)` (`plm/db/pool.py:31`)**: This is a warning, not an exception, and it has nothing to do with datetime comparison. It probably relates to commit `9f8a7b6` (worker concurrency raised to 10 against a pool of 5). It deserves a separate ticket to raise `pool_size` or `max_overflow`, but it did not fail this test.
- **`SKIPPED ... test_legacy_csv - legacy exporter removed`**: This is an intentional skip and is unrelated.
- **Commit `9f8a7b6` (concurrency)**: It is only relevant to the pool warning.

## Fix

Derive the window from `_last_sync` and normalize to aware UTC:

```diff
-from datetime import datetime
+from datetime import datetime, timezone
 ...
 def window_start(self):
     """Start of the UTC day for the last sync."""
-    return datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
+    last = self._last_sync
+    if last.tzinfo is None:  # defensive: legacy/naive values
+        last = last.replace(tzinfo=timezone.utc)
+    else:
+        last = last.astimezone(timezone.utc)
+    return last.replace(hour=0, minute=0, second=0, microsecond=0)
```

Swapping in `datetime.now(timezone.utc)` alone would clear the `TypeError` but leave the test **date-dependent**. It would compare today's midnight to a fixed 2026-12-01 timestamp, so it would pass or fail depending on when CI runs. Anchoring to `_last_sync` makes the result deterministic (`2026-12-01 00:00 UTC < 23:30 UTC`).

If the intended meaning really is "start of *today*", update the docstring and have the test inject or freeze the clock. I'm inferring the intent from the docstring and the test, so confirm with the code owner.

## Verification steps

1. Run `pytest tests/test_entitlement_sync.py::test_sync_window_boundary`, which should now pass.
2. Strengthen the test with `assert service.window_start() == datetime(2026, 12, 1, tzinfo=timezone.utc)`.
3. Add a case with a naive `_last_sync` and one with a non-UTC offset (e.g. UTC+5 near midnight) to confirm the normalization.
4. Run `grep -rn "utcnow()" plm/` and fix any other naive datetimes that might meet `TIMESTAMPTZ` values. `utcnow()` is also deprecated as of Python 3.12.
5. Run the full suite, and separately confirm the pool warning is tracked in its own ticket.

## Confidence

**High** that the naive/aware mismatch at `service.py:142` causes this failure, since the traceback shows it directly. **Medium** on the exact intended semantics of `window_start()`, which I inferred from the docstring and test, not from a spec.