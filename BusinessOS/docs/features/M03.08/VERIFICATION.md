# M03.08 verification

16 December 2026 IST / **PASS_REVIEW_REQUIRED** / HIGH risk / INV-004

[Approved design](APPROVAL.md) / [Implementation, reproduction and rollback](IMPLEMENTATION_EVIDENCE.md)

## Evidence

| Check | Actual outcome |
| --- | --- |
| CNT08-01 exact quantity | PASS. Accepts explicit zero for count and the configured precision. Rejects blank, negative, exponent, overflow and invalid one-piece quantities. |
| CNT08-02 native workflow | PASS, two cases. Full roster includes a zero-stock one-piece SKU. A partial count resumed in another authorized session. The two blind tallies disagreed, a fresh round retained the old rows, and matching tallies posted one linked correction. A matched count closed with zero movements. Cancellation retained history. |
| CNT08-03 stale state, commitments and race | PASS. Rejected the old review after an issue and again after a receipt restored the original balance with a newer version. Held stock blocked a negative variance and stayed committed until its authorized release. In the rebuilt race, 50 approvals produced one HTTP 200 and 49 HTTP 409 responses. All 50 retries reproduced the chosen receipt. Tenant B remained readable. p50 1,723 ms, p95 2,657 ms, total 2,738 ms. |
| CNT08-04 scope and authority | PASS. Two tenants, unassigned counter, closed request shape, CSRF, no blind stock or approval fields, maker-checker separation, approval cap, stale review and replay after revocation. |
| CNT08-05 transactions and recovery | PASS. Opposite signed changes could not bypass the supervisor's gross cap. Injected four failures including the second movement, the count command, the audit fact and the count outbox event. All rolled back. Worker termination before commit and after commit, stale generation, lease loss and Redis redelivery yielded three deduplicated count events. Tests rejected direct balance mutation and attempts to rewrite count history. |
| CNT08-06 migration | PASS. PostgreSQL 17.9 upgraded 27 to 28 migrations. Existing workspace, product, SKU, opening projection and active, expired and converted holds were preserved. Prisma drift and repeat deploy passed. Fresh databases ran in the native fixtures. |
| CNT08-07 browser | PASS. Three roles and six browser widths each at 320, 390, 768, 1280, 1440 and 1920 CSS px. Saved and resumed the tablet count. Cancelled one submit confirmation, blocked an intervening sale conflict, requested a new round, disabled posting offline, replayed a lost approval response and followed the owner's exact movement link. Journal retained the sale and appended one correction from 8 to 7. Counter save to visible status took 888 ms on the final run. |
| CNT08-08 bounded count and hot stock | PASS. 10,000 eligible positions and 10,000 preexisting movements for the hot SKU. Refused a full count above the 25-item fixture limit. The 25-item cycle posted one correction from 10,000 to 9,999 with Tenant B unchanged. Bound refusal plus snapshot took 704.74 ms. Approval plus parallel Tenant B read took 2,074.97 ms. Count line index scan took 0.174 ms. A single local measurement. |

## Builds and regressions

- API and Next.js production builds, repository lint and dependency rules, all 14 typecheck tasks, count test ESLint, Prisma validation, OpenAPI compatibility against HEAD and origin/main, additive migration preflight, Gitleaks and targeted static analysis passed. The exact commands appear in the implementation evidence. The API build initially surfaced an inferred enum type issue in the create DTO, which was corrected.
- First browser run timed out locating the counter selector. A response check and accessible combobox selector showed the page and API worked, and the browser rerun passed. A recovery fixture used the same key for a SKU and a second actor. Renaming the fixture's actor field unblocked the actual fault tests. The concurrency test initially read the reservation ID at the wrong level of the receipt. Reusing the existing release fixture resolved the test setup.
- The combined run executed 11 prior inventory, import, reservation, adjustment, permission and contract cases. Ten passed. The existing inventory replay stress test returned 16 successful receipts and 34 HTTP 503 responses under overlapping fixture load. The isolated rerun passed with all 50 responses HTTP 201 and identical receipts. The overlapping result remains part of the evidence.

## Browser images

| Role | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Owner | [1440](owner-1440.png) | [768](owner-768.png) | [390](owner-390.png) |
| Counter | [1440](counter-1440.png) | [768](counter-768.png) | [390](counter-390.png) |
| Supervisor | [1440](reviewer-1440.png) | [768](reviewer-768.png) | [390](reviewer-390.png) |

## Open review

- Independent inventory concurrency and security review, human merge approval and Engineering and merchant operations RG2 acceptance are pending. G-04 live exception policy and G-16 external validation remain open. The 25-item limit is fixture configuration. Larger full counts require qualification within a reviewed policy.
- Full manual accessibility checks for contrast, screen-reader and zoom are pending. The browser run exercised keyboard focus, reduced-motion emulation and reflow. Measured human usability and live staff workflows remain pending.
- Hosted CI, physical scanners, full load/backpressure characterization, instrumented pool/lock waits, migration namespace collision rehearsal and isolated backup restore are untested. Contention uses two NestJS instances in one test process. The rollback procedure retains movement provenance and all historical count evidence.
