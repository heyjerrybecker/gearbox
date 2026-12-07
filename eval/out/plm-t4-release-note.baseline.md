# PLM Connector 4.2.0 Release Notes

**Release date:** 2026-12-15

## Highlights

- Bulk entitlement import via CSV
- Fix for duplicate subscription rows on sync retry
- Faster catalog refresh
- **Breaking change:** the deprecated `/v1/entitlements/legacy` endpoint has been removed
- Security fix included (see [Security](#security))

## Breaking Changes

### Removal of `/v1/entitlements/legacy` (PLM-4740)

The deprecated `/v1/entitlements/legacy` endpoint has been removed. Its deprecation was announced in 4.0 (2026-03).

**Required action:** Update all clients that call `/v1/entitlements/legacy` to use `/v2/entitlements` before upgrading to 4.2.0. Requests to the removed endpoint will no longer succeed after the upgrade.

## New Features

### Bulk entitlement import via CSV (PLM-4701)

You can now import entitlements in bulk from a CSV file, with support for up to 25,000 rows per import. This reduces the effort of loading or updating large entitlement sets.

See [Known Issues](#known-issues) for guidance on large imports.

## Improvements

### Faster catalog refresh (PLM-4733)

Catalog refresh is 30% faster in internal benchmarking. There are no API changes associated with this improvement, and actual results will vary by environment and catalog size.

## Bug Fixes

### Duplicate subscription rows on sync retry (PLM-4715)

Fixed an issue where retrying a sync could create duplicate subscription rows.

## Security

This release includes a security fix. We recommend that all customers upgrade to 4.2.0. Additional details will be provided in a future security advisory.

## Known Issues

- **Large CSV imports may time out (tracked as PLM-4790):** CSV imports above 50,000 rows can time out after 30 minutes. Until this is fixed, split larger imports into batches of fewer than 50,000 rows.

## Supported Platforms

| Component | Supported versions |
|---|---|
| Red Hat Enterprise Linux (RHEL) | 8.8+ |
| OpenShift | 4.14+ |
| PostgreSQL | 14+ |