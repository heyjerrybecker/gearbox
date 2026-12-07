# PLM Services Digest — Week of 2026-11-28 to 2026-12-04

## Incidents

### INC-2214 — Entitlement API elevated 5xx errors
- **Status:** Open, ongoing
- **Impact:** Customer-impacting (eu-stage tenants); 2.1% avg 5xx rate vs 0.02% baseline
- **Started:** 2026-12-03 14:02 UTC, following the PLM Connector 4.2.0 rollout to the eu-stage shard
- **Owner:** mchen
- **Mitigation:** Traffic rollback to 4.1.9 scheduled for 2026-12-05 06:00 UTC
- **Next stakeholder update:** 2026-12-04 16:00 UTC
- **Note:** An automated page on 2026-12-02 09:44 UTC was a duplicate symptom alert for this incident and was closed as such.

## Upcoming changes

### CHG-1180 — PostgreSQL 14.9 minor upgrade, entitlement DB
- **Window:** 2026-12-06 02:00–04:00 UTC
- **Impact:** ~15 minutes of write unavailability on plm-prod
- **Action required:** Customers must pause CSV imports during the window

## Watch items

- **INC-2210 (resolved 2026-12-01):** Catalog refresh job deadlock; resolved via service restart and hotfix PLM-4733 backport. Internal-only, no customer impact; 38 min duration.
- **Sync-worker memory flap:** Auto-recovered page on plm-prod-07 (2026-11-30 03:12 UTC, 90 s duration); third flap this month on the same host; no ticket opened.
- **Entitlement sync p95 latency:** Up 12% week-over-week; below the 25% alert threshold and still within SLO. Continuing to monitor the trend.

## Noise excluded

Duplicate auto-page for INC-2214 (folded into the incident above); sync-worker flap and sub-threshold p95 latency metric retained as Watch items per rules.