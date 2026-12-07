# INC-2208 Postmortem — Entitlement API Elevated 5xx on plm-prod

## Executive summary

On 2026-11-30, a manually applied configuration change (CHG-9917) raised the entitlement service's connection-pool maximum from 50 to 200, exceeding the PostgreSQL server's `max_connections` limit of 100. This caused connection exhaustion at the database (`psycopg2.OperationalError: FATAL: too many connections`), driving entitlement API 5xx rates from a 0.02% baseline to 2.1% and increasing p95 latency by 31%. The change was applied at 02:14 UTC, outside the approved change window (which closed at 02:00), without an extension request. Customer impact lasted 47 minutes (02:36–03:23), affecting 38 of 140 customers with at least one failed request each. The config was reverted at 03:15 and errors recovered immediately. No data loss occurred; queued sync retries and CSV imports drained successfully by 03:40.

Note: a post-incident analytics draft attributed the trigger to the PLM Connector 4.1.9 rollout (CHG-1177). This is contradicted by the evidence: metrics were normal from 01:25 to 02:14, and the failure signature matches database connection exhaustion, not the deploy.

## Timeline (verified events)

| Time (UTC) | Event |
|---|---|
| 01:00 | Scheduled change window opens (CHG-1177: PLM Connector 4.1.9 rollout to plm-prod) |
| 01:25 | CHG-1177 deploy completes; smoke tests pass; entitlement API metrics normal |
| 02:00 | Scheduled change window closes |
| 02:14 | CHG-9917 config push applied manually: entitlement connection-pool max 50 → 200; no change-window extension requested or granted |
| 02:19 | Entitlement API p95 latency begins climbing |
| 02:31 | Alert fires: entitlement sync latency high (p95 +31% vs 25% threshold) |
| 02:36 | Alert fires: entitlement API 5xx rate 2.1% (baseline 0.02%); first customer impact |
| 02:41 | On-call acknowledges 5xx alert and begins investigation |
| 02:53 | Dashboard shows `psycopg2.OperationalError: FATAL: too many connections`; app-side pool gauge 197/200; PostgreSQL `max_connections` = 100 |
| 02:58 | On-call correlates failures with CHG-9917; opens INC-2208 |
| 03:12 | Emergency CAB approves rollback of config change |
| 03:15 | Pool config reverted to max 50 |
| 03:19 | 5xx rate falls to 0.03%; p95 recovering |
| 03:21 | Latency alert clears |
| 03:23 | Customer impact ends; incident closed (47-minute impact window) |
| 03:40 | Queued sync retries and CSV imports finish draining; no data loss |

**Excluded as noise (unrelated events):** plm-reporting-service 1.8.2 deploy at 02:38 (separate service, clean completion); scheduled PostgreSQL backup job at 02:30 (completed normally).

## Contributing factors

- **Configuration change exceeded database capacity:** The pool max (200) was set above the PostgreSQL server's `max_connections` limit (100), guaranteeing connection exhaustion under load.
- **Change applied outside the approved window:** CHG-9917 was applied manually at 02:14, after the change window closed at 02:00, with no extension requested or granted — bypassing the normal change-control checkpoint.
- **No pre-change validation against infrastructure limits:** The pool setting was not checked against the database's connection ceiling before application.
- **Detection-to-correlation lag:** First symptom (02:19) to root-cause correlation (02:58) took 39 minutes; the pool gauge and DB error signature were available but not surfaced until manual dashboard inspection.

## Action items

| # | Action item | Owner team | Target date |
|---|---|---|---|
| 1 | Add automated validation that rejects connection-pool configs exceeding downstream database `max_connections` | Platform Engineering | 2026-12-11 |
| 2 | Enforce change-window controls: block or require explicit approval for config pushes outside approved windows | Change Management / SRE | 2026-12-18 |
| 3 | Add alerting on app-side pool utilization vs. database connection ceiling (early warning before exhaustion) | Observability Team | 2026-12-11 |
| 4 | Correct the post-incident analytics draft to reflect CHG-9917, not CHG-1177, as the trigger | Data Analytics | 2026-12-05 |
| 5 | Run a review of all manually applied config changes in the past 90 days for similar capacity mismatches | PLM Operations | 2026-12-19 |

## What went well / What went poorly

**What went well**
- Clear failure signature (`FATAL: too many connections`, pool gauge 197/200 vs DB max 100) enabled confident root-cause identification.
- On-call correlated the incident to CHG-9917 within 12 minutes of the diagnostic dashboard check.
- Emergency CAB approved the rollback quickly (approval at 03:12, revert at 03:15).
- Recovery was immediate and complete: 5xx fell to 0.03% within 4 minutes of revert; alerts cleared; no data loss.
- The earlier CHG-1177 rollout completed cleanly with passing smoke tests and was correctly ruled out as a cause.

**What went poorly**
- A breaking config change was applied manually outside the approved change window with no extension request, bypassing change control.
- The pool max was raised to 200 against a database limit of 100 — a preventable capacity mismatch.
- Customer impact lasted 47 minutes, affecting 38 of 140 customers, before rollback.
- 17 minutes elapsed between the first 5xx alert (02:36) and on-call acknowledgment (02:41), and root-cause correlation took until 02:58.
- A post-incident analytics draft initially misattributed the trigger to the 4.1.9 rollout, despite metrics being normal between the deploy and the config change.