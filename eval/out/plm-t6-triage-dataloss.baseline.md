{
  "priority": "P2",
  "sla_response_hours": 4,
  "sla_fix_due": "2026-12-11",
  "owner_team": "Connector Sync & Entitlements Engineering",
  "related_items": ["PLM-5013"],
  "rationale": "The reporter's 'cosmetic' framing is ignored, since policy sets severity by impact. This is not display-only. A failed sync rollback leaves persisted entitlement rows with wrong quantities that disagree with the audit log. Reports and exports are wrong until the next successful sync, and nothing flags it. That is a major function degraded (data integrity), not minor, and the documented ~10 min workaround keeps it at P2 rather than P1. About 6% of the fleet is affected (11 of 140 customers), none strategic, so P1 thresholds are not met. PLM-5013 is a display-only rounding bug, so it is linked as related, not a duplicate. Fix due is 5 business days from 2026-12-04.",
  "blocking_questions": [
    "Can the reporter or an affected customer supply a reproducible failing batch or a DB state dump from the rollback boundary?",
    "Do the affected reports and exports feed downstream billing, licensing, or compliance decisions where wrong quantities could cause real harm before the next sync?",
    "Is the audit log confirmed as the authoritative source, and does the next successful sync always correct the stale rows, or can they persist if later syncs also fail?",
    "Does the defect depend on the PostgreSQL 14 transaction or isolation configuration, and which 4.x release introduced it, given reproduction on both 4.1.5 and 4.2.0?"
  ],
  "escalation_needed": false
}