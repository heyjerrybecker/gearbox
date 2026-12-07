# Open-Source Compliance Review Memo

**Product:** PLM Connector 4.2.0 (container image + RPM)
**Review date:** (pending — reviewer to date)
**Reviewer:** Open-source compliance review function

## Scope

Review of all nine components declared in the component inventory for PLM Connector 4.2.0, covering both distribution channels (container image and RPM), against the stated policy. Evidence is limited to the supplied inventory and policy; no source code or license texts beyond those described were examined.

## Method

Each component was evaluated for: (1) presence of declared and concluded licenses, (2) license compatibility with the Apache-2.0 plm-core and other components in the combined work, (3) linkage and its compliance implications, and (4) redistribution rights for customer distribution. Policy rules were applied as stated; gaps in evidence are flagged rather than assumed.

## Component findings

| Component | Declared | Concluded | Linkage | Verdict | Required action |
|---|---|---|---|---|---|
| plm-core 4.2.0 | Apache-2.0 | Apache-2.0 | internal, static | APPROVED | None. |
| libfastjson 0.99.9 | MIT | MIT | dynamic | APPROVED | Include MIT notice in distribution. |
| openssl 3.0.7 | Apache-2.0 | Apache-2.0 | dynamic (system) | APPROVED | Include notice; confirm Apache-2.0 attribution text. |
| ghostscript 9.56 | AGPL-3.0-only | AGPL-3.0-only | bundled binary | BLOCKED | Requires legal sign-off and written source offer per policy; default verdict BLOCKED until both are obtained. |
| mysql-connector-c 8.0.33 | GPL-2.0-only WITH FOSS exception | GPL-2.0-only WITH FOSS exception | dynamic | CONDITIONAL | FOSS exception resolves Apache-2.0 incompatibility; verify exception terms cover this use case and include GPL notice/exception text. |
| chart.js 4.4.0 | MIT | MIT | vendored JS, served | APPROVED | Include MIT notice in browser-served assets or About page. |
| vendor-telemetry-agent 1.3 | proprietary ("internal use only") | proprietary, no redistribution rights evidenced | bundled binary | BLOCKED | Obtain documented redistribution rights covering customer distribution and export-control classification; "internal use only" is insufficient. |
| libfoo 2.1 | MIT (package.json) | SSPL-1.0 (per policy: LICENSE file governs until resolved) | static | BLOCKED | Resolve metadata/license-file conflict; SSPL-1.0 conclusion is unassessed for compatibility — static linkage to Apache-2.0 core under SSPL-1.0 requires legal review or removal/replacement. |
| libtiff 4.5.0 | LGPL-2.1 | LGPL-2.1 | dynamic | CONDITIONAL | Provide LGPL notices and relink/source-offer compliance (source offer or written offer for libtiff source). |

## Blockers

1. **ghostscript 9.56 (AGPL-3.0-only):** No legal sign-off or written source offer is evidenced. Policy default verdict is BLOCKED.
2. **vendor-telemetry-agent 1.3 (proprietary):** License text states "internal use only," which does not cover customer distribution; no export-control classification is documented.
3. **libfoo 2.1 (MIT/SSPL-1.0 conflict):** Declared license conflicts with shipped LICENSE file. Per policy, SSPL-1.0 governs until resolved; SSPL-1.0 compatibility with the Apache-2.0 statically linked core has not been assessed and no resolution is evidenced.

## Conditions

- **mysql-connector-c:** Ship only if the FOSS exception terms are confirmed to cover this distribution and use; include GPL-2.0 + exception license text and notices.
- **libtiff:** Ship only with LGPL-2.1 notices and relink/source-offer compliance in both the container image and RPM.
- **SBOM completeness:** Policy requires both declared and concluded licenses for every distributed component. The inventory does not evidence a complete SBOM; one must be produced and verified before sign-off.
- **Notices:** MIT and Apache-2.0 attribution/notice files must be included for libfastjson, openssl, chart.js, and plm-core in both distribution formats.

## Sign-off recommendation

**Do not ship.** Three components are BLOCKED (ghostscript, vendor-telemetry-agent, libfoo). Recommended path to approval:

1. Obtain legal sign-off and a written source offer for ghostscript, or remove/replace it with a permissively licensed PDF export tool.
2. Obtain redistribution rights and export-control classification for vendor-telemetry-agent, or remove it from customer-distributed artifacts.
3. Resolve the libfoo license conflict; if SSPL-1.0 is confirmed, replace the library or obtain legal approval for its use.
4. Complete the SBOM with declared and concluded licenses for all components and satisfy the LGPL/GPL conditions above.

Re-review is required after remediation; a conditional ship is not available while any BLOCKED component remains in the distributed artifact.