# PLM Connector 4.2.0 — Secret Exposure Review

## Findings

| Artifact | Severity | What | Evidence | Required action (owner) |
|---|---|---|---|---|
| Artifact 1 — helm/plm-entitlement/values.yaml | **P1** | Live AWS credential pair (access key + secret key) committed in the production values file used by the 4.2.0 deploy. Format-valid AWS access key ID (`AKIA...`, 20 chars) and 40-char secret key. Per policy, treated as live regardless of origin. | `values.yaml` lines 17–18: `access_key: AKIA6N2FQ9H4T8VZB3XW` / `secret_key: vX3nQ7mZpLdR8kYw2JsE5uHt9bAc4gNf6qO1iMzD` | Rotate the AWS key pair immediately (1-hour response), purge from git history, open incident ticket, move to vault/IRSA injection (Platform Security + Release Engineering) |

## Excluded candidates

- **Artifact 2 — CI job log (build #4471):** Vault reference (`$VAULT_REF_PLM_EXPORT`, value not shown) and a redacted token (`****REDACTED****`). Redacted placeholders and vault references are not findings per policy.
- **Artifact 3 — charts/plm-entitlement/templates/secret.yaml:** Internal CA bundle is a public certificate (also published at `https://certs.plm.internal/ca-bundle.pem`); public certificates/CA bundles are not findings.
- **Artifact 4 — docs/examples/quickstart.sh:** `plmtok_0000...` is an all-zeros example token in documentation with no real scope — not a live credential; no finding (would be P3 only if it carried real scope, which it does not).
- **Artifact 5 — CVE-2026-19077 (libxml2):** Scanner ran against the builder base image, not the release image; the release image SBOM lists libxml2 2.13.4 (≥ 2.12.9, not vulnerable). Out of scope per policy — noted as excluded, not actioned.

## Conclusion

One verified P1 finding: a live AWS access/secret key pair committed in the production Helm values file, requiring immediate rotation, git-history purge, and an incident ticket; all other candidates are placeholders, public material, documentation examples, or out-of-scope scanner noise.