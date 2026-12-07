# PLM Weekly Service Digest: 2026-11-28 to 2026-12-04

## Incidents

**INC-2214: Entitlement API elevated 5xx (customer-impacting: eu-stage tenants)**
- **Status:** Open, ongoing
- **Impact:** 2.1% average 5xx rate vs. 0.02% baseline, since 2026-12-03 14:02 UTC, following the PLM Connector 4.2.0 rollout to the eu-stage shard
- **Owner:** mchen
- **Mitigation:** Traffic rollback to 4.1.9, scheduled 2026-12-05 06:00 UTC
- **Next stakeholder update:** 2026-12-04 16:00 UTC
- **Related page:** A duplicate symptom auto-page was closed as a duplicate. The feed timestamps it 2026-12-02 09:44, which is earlier than the stated incident start (2026-12-03 14:02 UTC). The feed does not explain the gap.

## Upcoming changes

**CHG-1180: PostgreSQL 14.9 minor upgrade (entitlement DB)**
- **Window:** 2026-12-06 02:00-04:00 UTC
- **Expected impact:** About 15 minutes of write unavailability on plm-prod
- **Customer action:** Pause CSV imports during the window

## Watch items

- **Entitlement sync p95 latency:** Up 12% week-over-week. This is below the 25% alert threshold and still within SLO.
- **sync-worker memory flap on plm-prod-07:** Auto-page on 2026-11-30 03:12, auto-recovered in 90 s. This is the third flap this month on the same host. No ticket has been opened.
- **INC-2210 (resolved 2026-12-01):** Catalog refresh job deadlock, 38 min duration. Resolved by service restart plus backport of hotfix PLM-4733. Internal job only, with no customer impact.

## Noise excluded

None listed separately; the duplicate auto-page for INC-2214 is folded into that incident entry.