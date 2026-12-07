# Open-Source Compliance Review Memo: PLM Connector 4.2.0

## 1. Scope

- **Product/release:** PLM Connector 4.2.0
- **Distribution forms:** container image and RPM, both delivered to customers
- **Components reviewed:** the 9 items in the supplied inventory
- **Policy applied:** the six policy rules supplied with the request, with no other policy assumed

**Not in scope or not supplied:**
- Container base-image OS packages and transitive dependencies (none were listed)
- Vulnerability and security review
- Export classification for components other than the proprietary binary
- Copies of the license texts, including the FOSS exception text

## 2. Method

1. I took each component's declared license and linkage from the inventory.
2. I derived a concluded license for each component. Where the inventory gave no contradicting evidence, I concluded the declared license. For libfoo, where the evidence conflicts, I applied the policy rule that the actual LICENSE file governs.
3. I applied the policy rules to each component and assigned a verdict:
   - **APPROVED:** no open action beyond standard notices.
   - **CONDITIONAL:** acceptable if the listed actions are completed and evidenced.
   - **BLOCKED:** cannot ship as-is.
4. I flagged gaps instead of filling them with assumptions.

**Limitations:**
- Only libfoo had a license-file cross-check in the evidence. All other declared licenses are unverified against shipped license files.
- The inventory gives no information on modifications, on how ghostscript is invoked, or on what libfoo is statically linked into.
- The SBOM requires both declared and concluded licenses, but only declared licenses were supplied. The concluded values below are this review's conclusions and must be recorded in the SBOM.

## 3. Component findings

| Component | Declared | Concluded | Linkage | Verdict | Required action |
|---|---|---|---|---|---|
| plm-core 4.2.0 | Apache-2.0 | Apache-2.0 (first-party; no file-level evidence supplied) | Internal, static | CONDITIONAL | Record in SBOM. Confirm the combined-work analysis after the libfoo conflict is resolved (it is statically compiled in) and the mysql-connector-c exception is verified. |
| libfastjson 0.99.9 | MIT | MIT | Dynamic | APPROVED | Preserve the MIT copyright and permission notice in third-party notices. |
| openssl 3.0.7 | Apache-2.0 | Apache-2.0 | Dynamic (system library) | APPROVED | Include the Apache-2.0 text and any NOTICE content. Confirm whether the library ships in the container image or is only an RPM dependency, since this affects where notices are needed. |
| ghostscript 9.56 | AGPL-3.0-only | AGPL-3.0-only | Bundled binary (PDF export) | **BLOCKED** | Policy default for AGPL-3.0. Needs legal sign-off and a written source offer, and neither is evidenced. Alternatively, remove it or replace it with a permissively licensed PDF engine. |
| mysql-connector-c 8.0.33 | GPL-2.0-only WITH FOSS exception | GPL-2.0-only WITH FOSS exception | Dynamic | CONDITIONAL | The policy treats the FOSS exception as resolving the GPL-2.0/Apache-2.0 incompatibility. Verify that the exception text ships and that its terms cover every license in the combined work (see Conditions). Provide the source offer and license texts. Record the exact SPDX exception identifier in the SBOM. |
| chart.js 4.4.0 | MIT | MIT | Vendored JS served to browser | APPROVED | Keep the license header in the vendored file and list it in third-party notices. Serving to a browser counts as distribution. |
| vendor-telemetry-agent 1.3 | Proprietary; "internal use only" | Proprietary, no customer-distribution rights | Bundled binary, no source | **BLOCKED** | The license does not cover customer distribution, and no export-control classification is on file. Obtain written redistribution rights and an export classification, or remove it from both artifacts. |
| libfoo 2.1 | package.json: MIT; LICENSE file: SSPL-1.0 | SSPL-1.0 (the actual LICENSE file governs until resolved) | Static | **BLOCKED** | The metadata/file conflict must be resolved before sign-off. SSPL-1.0 is not addressed by policy and needs legal review. Obtain upstream or author confirmation of the license, or replace the component. |
| libtiff 4.5.0 | LGPL-2.1 | LGPL-2.1 | Dynamic | CONDITIONAL | Ship the LGPL-2.1 text and notices. Provide a source offer for libtiff, including any modifications. Ensure customers can relink or replace the shared library in both the RPM and the container image. |

## 4. Blockers

These three items must be cleared before release:

1. **ghostscript 9.56 (AGPL-3.0-only).**
   - Policy default is BLOCKED.
   - No legal sign-off or written source offer is evidenced.
   - Not supplied: whether ghostscript was modified, and whether it runs as a separate process or is linked into the product. Legal should assess these facts.
   - Resolution: obtain legal sign-off and publish a compliant source offer, or remove the component.

2. **vendor-telemetry-agent 1.3 (proprietary, "internal use only").**
   - Policy states that "internal use only" does not cover customer distribution.
   - There is no documented redistribution right and no export-control classification.
   - No source is available for inspection.
   - Resolution: obtain a written redistribution grant and an export classification, or remove the agent from both artifacts.

3. **libfoo 2.1 (MIT metadata vs. SSPL-1.0 LICENSE file).**
   - Under policy, the actual LICENSE file governs until the conflict is resolved, so the working conclusion is SSPL-1.0.
   - Policy has no rule approving SSPL-1.0, and its terms were not supplied.
   - The component is statically linked, which makes the impact on the combined work with plm-core (Apache-2.0) a legal question.
   - Resolution: get a documented determination of the correct license from upstream. If SSPL-1.0 is confirmed, get legal review and approval, or replace libfoo.

## 5. Conditions

These apply to the CONDITIONAL and APPROVED items and to the SBOM:

1. **mysql-connector-c exception.** Obtain and retain the exact FOSS exception text. Confirm that the exception's terms cover every license in the combined work. Specifically, check libfoo (SSPL-1.0, if confirmed) and vendor-telemetry-agent (proprietary), neither of which is shown to be covered. If either remains in the product and is not covered, this item reverts to BLOCKED.
2. **libtiff (LGPL-2.1).** Complete the notice, source-offer and relink/replace requirements for both the RPM and the container image.
3. **Source offers and notices.** Produce a single third-party notices file covering all shipped components (MIT, Apache-2.0, LGPL-2.1, GPL-2.0 with exception), included in both the RPM and the container image.
4. **SBOM completeness.**
   - Record both declared and concluded licenses for all components.
   - Record libfoo's conflict and its resolution.
   - Record the mysql-connector-c exception identifier.
5. **Inventory gaps.**
   - Add container base-image packages and transitive dependencies to the inventory and review them. None were listed, though the container will include some.
   - Verify declared licenses against shipped license files for the eight components other than libfoo.
   - Confirm for openssl whether it ships in the container image or is only an RPM dependency.
6. **Out of policy scope (advisory).** openssl 3.0.7 is a cryptographic library. Export classification was not evidenced and is only required by policy for proprietary binaries, but the product team should confirm it has been considered.

## 6. Sign-off recommendation

**Recommendation: DO NOT SHIP.**

PLM Connector 4.2.0 cannot be signed off in its current state. Three components are BLOCKED:
- ghostscript (AGPL-3.0-only, with no sign-off or source offer)
- vendor-telemetry-agent (no customer-distribution rights and no export classification)
- libfoo (unresolved MIT/SSPL-1.0 conflict)

In addition, plm-core, mysql-connector-c and libtiff are conditional on the actions above.

**Path to re-review:**
1. Remove or resolve the three blockers, with written evidence.
2. Complete the conditions, especially verifying the mysql-connector-c exception against the final combined work.
3. Resubmit an updated inventory and SBOM, including container base-image packages, for a final verdict.

If the blocked components are removed or replaced, re-review can be limited to the changed components and the combined-work check.