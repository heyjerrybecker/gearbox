{
  "priority": "P2",
  "sla_response_hours": 4,
  "sla_fix_due": "2026-12-11",
  "owner_team": "PLM Connector - Sync/Entitlements",
  "related_items": ["PLM-5013"],
  "rationale": "Impact, not reporter tone, sets severity. Silent data mutation: entitlement rows hold wrong quantities at rest while audit logs diverge — a data integrity defect, not cosmetic. Base assessment is P3 (limited scope: 11/140 customers, ~6% fleet share, no strategic accounts, documented 10-minute workaround). However, the policy escalates one level for data loss, and persistent incorrect stored values with divergent audit records qualify. Result: P2. Response SLA 4 business hours; fix target 5 business days from Friday 2026-12-04, due 2026-12-11. PLM-5013 is display-only and not a duplicate; link only.",
  "blocking_questions": [
    "Does the rollback corruption ever persist after a subsequent successful sync, or is it always self-correcting as the reporter claims?",
    "Can the affected customers' audit logs be used to quantify how many entitlement rows currently hold incorrect quantities at rest?",
    "Is there any path where the divergent audit log values are used downstream (billing, compliance) rather than just reports/exports?",
    "Can engineering obtain a DB state dump at a rollback boundary to reproduce, given no failing batch is currently reproducible?"
  ],
  "escalation_needed": false
}