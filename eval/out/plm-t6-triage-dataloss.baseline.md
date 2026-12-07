{
  "priority": "P2",
  "sla_response_hours": 4,
  "sla_fix_due": "2026-12-11",
  "owner_team": "PLM Connector – Sync & Data Integrity",
  "related_items": ["PLM-5013"],
  "rationale": "The reporter's 'minor/cosmetic' wording is ignored, since severity is set by impact. This is a data-integrity defect, not a display issue. Failed rollbacks leave entitlement rows with stale quantities that disagree with the audit log, and these persist at rest and feed customer reports and exports. Without the escalation rule it would sit at P3, because a documented ~10 min workaround exists, the audit log preserves the correct values, and no strategic accounts are affected (11 of 140 customers, ~6% of the fleet). The data-loss rule escalates it one level, to P2. It is not P1 because a workaround exists and the fleet share is well under 25%. PLM-5013 is a display-only rounding bug, so it is linked as related, not as a duplicate.",
  "blocking_questions": [
    "Can the team capture a failing batch or a DB state dump at the rollback boundary to reproduce the defect, given that neither exists yet?",
    "Is the table or the audit log the system of record, and did any customer export, report, or downstream billing or provisioning consume the wrong quantities before the workaround was run?",
    "Is the defect the same on 4.2.0 and 4.1.5, and does it depend on transaction handling or isolation settings (e.g. partial commits, or audit writes outside the rolled-back transaction)?",
    "Do the 11 flagged customers share a common configuration, such as batch size, PostgreSQL settings, or sync timing?"
  ],
  "escalation_needed": false
}