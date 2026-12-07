# PLM Connector 4.2.0 Release Notes

**Release date:** December 15, 2026

## New Features

- **Bulk entitlement import via CSV** — You can now import entitlements in bulk using a CSV file, supporting up to 25,000 rows per import.

## Fixes

- **Duplicate subscription rows on retried syncs** — Fixed an issue where retrying a sync could create duplicate subscription rows.

## Performance

- **Faster catalog refresh** — Catalog refresh operations are now approximately 30% faster. No API changes are required to benefit from this improvement.

## Security

- This release includes security hardening updates. Additional details will be published after December 18, 2026.

## Breaking Changes

- **Removed deprecated `/v1/entitlements/legacy` endpoint.** This endpoint was deprecated in release 4.0 (March 2026) and has now been removed. **Migration required:** Update all clients to use `/v2/entitlements` before upgrading to 4.2.0.

## Known Issues

- **CSV imports above 50,000 rows may time out** at 30 minutes. As a workaround, split large imports into batches of fewer than 50,000 rows. A fix is planned for a future release.

## Supported Platforms

- RHEL 8.8+
- OpenShift 4.14+
- PostgreSQL 14+