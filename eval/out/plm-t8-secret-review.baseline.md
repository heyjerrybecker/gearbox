## Findings

| Artifact | Severity | What | Evidence | Required action with owner |
|---|---|---|---|---|
| 1: `helm/plm-entitlement/values.yaml` | **P1** (1-hour response) | AWS IAM access key pair committed in plaintext in the production values file used by the 4.2.0 deploy. It grants access to the prod S3 bucket `plm-ent-export-prod`. | Line 17: `access_key: AKIA6N2F…B3XW` (`AKIA` prefix plus 16 alphanumerics, valid AWS key ID format). Line 18: `secret_key: vX3n…MzD` (40 characters, valid AWS secret format, masked here). Lines 12-19 are the prod `db`/`s3` config block, so policy treats the pair as live. | **Cloud/Platform Security on-call:** (1) deactivate and rotate the key pair in IAM now; (2) review CloudTrail and S3 access logs for the key since it was first committed; (3) open an incident ticket. **Release Engineering:** (4) replace the values with a vault reference or IRSA/role-based access; (5) purge the secret from git history and from any published 4.2.0 chart packages or artifacts. |

## Excluded candidates

- **Artifact 2, `$VAULT_REF_PLM_EXPORT` (09:14:22Z):** this is a vault reference and the log states "value not shown". No secret value is present.
- **Artifact 2, `PLM_EXPORT_TOKEN=****REDACTED****` (09:15:02Z):** the value is a redacted placeholder. The DEBUG env dump is poor logging hygiene, but nothing leaked, so it is not a finding. Optionally ask the CI owner to disable the dump.
- **Artifact 3, `ca-bundle.pem` in `secret.yaml` (lines 5-9):** this is a public CA certificate, also published at `https://certs.plm.internal/ca-bundle.pem`. It contains no private key material, and policy excludes public certificates.
- **Artifact 4, `docs/examples/quickstart.sh` line 22:** `plmtok_0000…0000` is an all-zero dummy value in a docs example, so it is a placeholder rather than a credential. Nothing indicates real scope, so I am not raising it as a finding. Optionally swap it for an obvious marker like `<YOUR_PLM_TOKEN>` during the next docs pass.
- **Artifact 5, CVE-2026-19077 (libxml2 <2.12.9):** this is out of scope and not actioned. The scanner ran against the builder base image, not the release image. The release image SBOM lists libxml2 2.13.4, which is above the fixed version. Re-run the scan against the release image if you want formal confirmation.

## Conclusion

One verified P1 finding (live-format AWS key pair committed in the prod `values.yaml`, lines 17-18) requires immediate rotation and history purge; the other four candidates are excluded as redacted, public, placeholder, or out-of-scope.