{
  "priority": "P3",
  "sla_response_hours": 16,
  "sla_fix_due": "2026-12-08",
  "owner_team": "PLM Connector Engineering",
  "related_items": ["PLM-5013"],
  "rationale": "P3: limited data-integrity inconsistency during failed sync rollback, <0.5% rows and 11/140 customers, none strategic; documented re-run workaround exists. Not P4 because data mutation/audit mismatch, not cosmetic. Not P2 because no major outage or high-strategic limited set; no data loss escalation. P3 response due 2026-12-08; fix target is next minor release (date not specified in policy).",
  "blocking_questions": [
    "Can we obtain a reproducible failing batch and DB state dump at the rollback boundary?",
    "Which 11 customers are affected, and are any strategic accounts not reflected in telemetry?",
    "Is the audit log post-sync value authoritative for reconciliation, and does re-running restore all affected rows?",
    "What is the scheduled date for the next minor release?"
  ],
  "escalation_needed": false
}