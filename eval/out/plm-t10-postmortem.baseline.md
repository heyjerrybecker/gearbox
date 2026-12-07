# Postmortem: INC-2208, Entitlement API elevated 5xx on plm-prod

**Date:** 2026-11-30 (all times UTC)
**Impact window:** 02:36–03:23 (47 minutes)

## Executive summary

At 02:14 an engineer manually applied config push CHG-9917, raising the entitlement API connection-pool max from 50 to 200. The push was applied after the 02:00 close of the change window, and no extension was requested or granted. The PostgreSQL server's `max_connections` is 100, so the new pool ceiling was twice what the database accepts. Entitlement p95 latency began climbing at 02:19, and the 5xx rate reached 2.1% (baseline 0.02%) at 02:36, which was the first customer impact. Pods logged `psycopg2.OperationalError: FATAL: too many connections`, and the app-side pool gauge read 197/200.

The on-call engineer correlated the failures with CHG-9917 at 02:58. Emergency CAB approved a rollback at 03:12, and the pool was reverted to 50 at 03:15. The 5xx rate returned to 0.03% by 03:19, and customer impact ended at 03:23. Queued sync retries and CSV imports drained by 03:40 with no data loss. In total, 38 of 140 customers (about 27%) had at least one failed request.

The evidence does **not** support the draft analytics claim that the PLM Connector 4.1.9 rollout was the trigger (see Contributing factors).

## Timeline

Verified events from the raw timeline:

| Time (UTC) | Event |
|---|---|
| 01:00 | Change window opens (CHG-1177: PLM Connector 4.1.9 rollout to plm-prod). |
| 01:25 | CHG-1177 deploy completes. Smoke tests pass and entitlement API metrics are normal. |
| 02:00 | Change window closes. |
| 02:14 | CHG-9917 (entitlement connection-pool max 50 → 200) applied manually. No change-window extension was requested or granted. |
| 02:19 | Entitlement API p95 latency begins climbing. |
| 02:31 | Alert: "entitlement sync latency high" (p95 +31% vs 25% threshold). |
| 02:36 | Alert: entitlement API 5xx at 2.1% (baseline 0.02%). **First customer impact.** |
| 02:41 | On-call acknowledges the 5xx alert and begins investigation. |
| 02:53 | Pods log `FATAL: too many connections`. Pool gauge reads 197/200. Config inventory shows PostgreSQL `max_connections` = 100. |
| 02:58 | On-call correlates failures with CHG-9917 and opens INC-2208. |
| 03:12 | Emergency CAB approves rollback of the config change. |
| 03:15 | Pool config reverted to max 50. |
| 03:19 | 5xx rate falls to 0.03%. p95 recovering. |
| 03:21 | Latency alert clears. |
| 03:23 | Customer impact ends and the incident is closed. |
| 03:40 | Queued sync retries and CSV imports finish draining. No data loss. |

Key intervals:
- Change to first customer impact: 22 min (02:14 → 02:36).
- First customer impact to incident opened: 22 min (02:36 → 02:58).
- Change to rollback applied: 61 min (02:14 → 03:15).
- Rollback applied to impact end: 8 min (03:15 → 03:23).

**Events present in the timeline but not causal (noise):**

| Time (UTC) | Event | Why excluded |
|---|---|---|
| 02:30 | Scheduled PostgreSQL backup job | Completed normally. Documented as unrelated. |
| 02:38 | plm-reporting-service 1.8.2 deploy | Separate service, unrelated change, completed cleanly. It also began after latency had already started climbing (02:19). |

## Contributing factors

**Direct cause (supported by the timeline)**
- CHG-9917 set the app-side pool max (200) well above the PostgreSQL server `max_connections` (100). The evidence for this:
  - Latency began rising 5 minutes after the change.
  - Pods logged `too many connections`.
  - The pool gauge read 197/200 against a server limit of 100.
  - Reverting to 50 restored service within 4–8 minutes.

**Process factors**
- The change was applied manually, outside the change window (closed 02:00), with no extension requested or granted.
- Nothing in the timeline shows the new pool size was checked against the database's `max_connections` before it was applied.
- Correlation with the change took 22 minutes from first customer impact. The 02:53 dashboard findings were what pointed to connection exhaustion.
- Emergency CAB approval took 14 minutes (02:58 → 03:12) for a revert of a config change.

**Examined and not supported by evidence**
- **PLM Connector 4.1.9 rollout (CHG-1177):** The draft analytics claim is contradicted by the timeline. Smoke tests passed, and metrics were normal from 01:25 until 02:14. The failure signature (`too many connections`) matches DB connection exhaustion, not a deploy fault.
- **PostgreSQL backup (02:30)** and **plm-reporting-service 1.8.2 (02:38):** Both are documented as unrelated and completed cleanly.

**Not established by the timeline**
- Why the pool was being raised to 200 (the motivation for CHG-9917).
- Whether other clients share the PostgreSQL server, and the replica count of the entitlement API.
- Why the pool gauge could read 197 against a server limit of 100.

## Action items

Owners are teams proposed from the roles implied in the timeline. Target dates are proposed and should be confirmed in the review.

| # | Action | Owner team | Target date |
|---|---|---|---|
| 1 | Confirm pool max = 50 is the persisted value in the config source of truth, so the revert cannot be overwritten. | PLM Platform Engineering | 2026-12-02 |
| 2 | Correct the analytics draft: remove the 4.1.9 attribution and cite CHG-9917 / DB connection exhaustion. | Incident Review / Analytics | 2026-12-02 |
| 3 | Document why CHG-9917 was requested. If the capacity need is real, plan a sized change that covers both the pool and the DB `max_connections`. | Entitlement API team + DBA | 2026-12-04 |
| 4 | Add a pre-apply validation that rejects pool settings exceeding PostgreSQL `max_connections`, accounting for all replicas and clients sharing the server. | PLM Platform Engineering | 2026-12-11 |
| 5 | Block or require explicit approval for manual production config pushes outside an open change window. | Change Management | 2026-12-11 |
| 6 | Add alerts on DB connection saturation and app pool saturation, so exhaustion is detected before 5xx rises. | SRE / Observability | 2026-12-11 |
| 7 | Show recent production config changes alongside entitlement alerts and dashboards, to shorten change correlation. | SRE / Observability | 2026-12-18 |
| 8 | Evaluate a pre-approved or expedited path for rolling back config changes made under CAB scope. | Change Management | 2026-12-18 |

## What went well / What went poorly

**What went well**
- Alerts fired on both latency (02:31) and 5xx (02:36), and on-call acknowledged within 5 minutes of the 5xx alert.
- Dashboard and config inventory data (02:53) quickly exposed the pool/`max_connections` mismatch.
- The rollback was effective: the 5xx rate recovered 4 minutes after the revert, and impact ended 8 minutes after it.
- Queued retries and CSV imports drained fully with no data loss.
- CHG-1177 was correctly identified as healthy, since smoke tests passed and metrics were normal after rollout.

**What went poorly**
- A manual production config change was made after the change window closed, with no extension.
- A pool size twice the database connection limit was applied with no apparent validation.
- Latency began degrading at 02:19, but the first alert fired at 02:31 (12 minutes), and customer impact began before anyone investigated.
- It took 22 minutes from first customer impact to correlate with CHG-9917 and open the incident, and 61 minutes from the change to the revert.
- A draft analytics report misattributed the cause to an unrelated deploy.
- The incident was closed at 03:23, 17 minutes before retry queues finished draining (03:40).