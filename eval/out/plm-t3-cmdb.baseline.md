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
    "ci_id": 1.0,
    "name": 0.98,
    "environment": 0.95,
    "owner_team": 0.92,
    "owner_contact": 0.75,
    "os_version": 0.93,
    "ip_address": 0.97,
    "criticality": 0.95,
    "lifecycle_state": 0.9,
    "serial_number": 0.0
  },
  "conflicts": [
    {
      "field": "environment",
      "cmdb": "staging",
      "evidence": "Discovery hostname plm-ent-prod-03; Kubernetes namespace plm-prod with label env=prod; DNS name under prod.plm.internal. All sources agree on prod. Evidence is dated 2026-12-02, while the CMDB record was last updated 2026-03-11.",
      "resolution": "Updated to prod. No field has verified_by set, and several independent sources agree. The CMDB value is most likely stale or was mis-entered."
    },
    {
      "field": "os_version",
      "cmdb": "RHEL 8.4",
      "evidence": "Discovery scan reports RHEL 8.6 with high confidence.",
      "resolution": "Updated to RHEL 8.6. Automated discovery outranks stale manual technical fields."
    },
    {
      "field": "owner",
      "cmdb": "jdoe",
      "evidence": "jdoe left the company on 2026-08-15. The cloud tag Owner=team-plm-core, and the org chart lists A. Rivera as manager of team-plm-core.",
      "resolution": "Owner is now the responsible team, team-plm-core, instead of an individual. owner_contact is set to the team manager, A. Rivera. This is a manager contact rather than a confirmed team mailbox, so confidence is lower."
    },
    {
      "field": "criticality",
      "cmdb": "tier-3",
      "evidence": "The service catalog gives business criticality tier-1. It also marks the service revenue-critical with a 1-hour RTO, and it depends on entitlement-db (tier-1).",
      "resolution": "Updated to tier-1 from the service catalog's business criticality. The legacy CMDB tier is not authoritative."
    }
  ],
  "recommended_actions": [
    "Collect the serial number or asset identifier and populate serial_number. It is left null because no evidence supports a value. It may be a virtual or cloud instance, so confirm whether an instance ID is the right identifier.",
    "Have team-plm-core (A. Rivera or a delegate) review and set verified_by on this record so future discovery conflicts are handled under the verified-field rule.",
    "Confirm whether a separate staging CI exists for plm-entitlement-api. If it does, make sure this record is not conflating the two, since the IP, hostname and DNS all point to prod.",
    "Flag the release candidate image (plm/entitlement-api:4.2.0-rc3) running in prod with 6 replicas to the service owner. Confirm it is an approved release, because an RC tag in a tier-1 prod service is unusual.",
    "Record the hostname plm-ent-prod-03 and the DNS alias plm-entitlement-api.prod.plm.internal on the CI, or link it to the host CI, if the CMDB schema supports it.",
    "Add the CostCenter=PLM-Platform tag to the CI's financial attributes if the schema supports it.",
    "Confirm the CI's dependency relationship to entitlement-db (tier-1) in the CMDB relationship map.",
    "Review the CI's lifecycle_state and last_updated date. lifecycle_state is kept as active and is consistent with the running deployment, but the record was stale (2026-03-11) before this reconciliation."
  ]
}
```