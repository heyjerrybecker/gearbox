```json
{
  "ci_id": "CI-004821",
  "name": "plm-entitlement-api",
  "environment": "prod",
  "owner_team": "team-plm-core",
  "owner_contact": "a.rivera@example.com",
  "os_version": "RHEL 8.6",
  "ip_address": "10.20.4.11",
  "criticality": "tier-1",
  "lifecycle_state": "active",
  "serial_number": null,
  "last_discovered": "2026-12-02",
  "confidence": {
    "environment": 0.95,
    "owner_team": 0.95,
    "owner_contact": 0.9,
    "os_version": 0.95,
    "ip_address": 0.98,
    "criticality": 0.9,
    "name": 0.95,
    "lifecycle_state": 0.7,
    "serial_number": 0.0
  },
  "conflicts": [
    {
      "field": "environment",
      "cmdb": "staging",
      "evidence": "prod (Kubernetes label env=prod, namespace plm-prod, DNS prod.plm.internal)",
      "resolution": "evidence_wins"
    },
    {
      "field": "owner",
      "cmdb": "jdoe",
      "evidence": "jdoe departed 2026-08-15; cloud tag Owner=team-plm-core, manager A. Rivera",
      "resolution": "evidence_wins"
    },
    {
      "field": "os_version",
      "cmdb": "RHEL 8.4",
      "evidence": "RHEL 8.6 (discovery scan, high confidence)",
      "resolution": "evidence_wins"
    },
    {
      "field": "criticality",
      "cmdb": "tier-3",
      "evidence": "tier-1 (service catalog, revenue-critical, RTO 1 hour)",
      "resolution": "evidence_wins"
    }
  ],
  "recommended_actions": [
    "Collect serial_number via physical/asset audit; currently unknown.",
    "Update CMDB environment from staging to prod and notify downstream consumers of the promotion.",
    "Escalate tier-1 criticality mismatch: ensure DR/backup policies meet RTO 1 hour.",
    "Review hostname record: discovery shows plm-ent-prod-03; consider adding hostname field to CMDB schema.",
    "Confirm A. Rivera as accountable owner and update change-approval routing previously tied to jdoe.",
    "Note deployment is running release candidate image plm/entitlement-api:4.2.0-rc3 in prod; verify release status."
  ]
}
```