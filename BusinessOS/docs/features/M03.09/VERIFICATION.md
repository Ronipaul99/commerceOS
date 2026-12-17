# M03.09 verification

**PASS_REVIEW_REQUIRED for synthetic fixtures only.** [Approval](APPROVAL.md) / [Implementation, exact commands and rollback](IMPLEMENTATION_EVIDENCE.md) / [Tests](../../../tests/transfers/)

16 December 2026. Local verification by the implementer. Eight distinct transfer cases passed across runs. Earlier failures and remaining review obligations are listed below. No customer data, hosted CI, independent review, merge or release is claimed.

| Proof | Observed result |
| --- | --- |
| TR09-01 arithmetic | Exact eight-place acceptance and damage split, over-receipt, invalid and duplicate lines rejected. |
| TR09-02 INV-004 and INV-AC4 | PostgreSQL and HTTP. Started with 10 on hand, 2 reserved and 1 converted commitment. Available fell from 7 to 2 at pick. Dispatch left 5 on hand, 2 available at source, 5 in transit and zero at destination. Receipt of 3 left 2 in transit. Accepting 1 more with 1 damaged left 4 available at destination. Confirmed manager resolution, recovered shortage, pre-dispatch cancellation, cancellation versus dispatch, negative and duplicate rejection. A one-piece transfer blocked duplicate creation during transit, then left 1 at destination and zero at source. |
| TR09-03 concurrency | Two independent NestJS instances with shared PostgreSQL. 50 competing picks of the same last unit produced 1 success and 49 conflicts. A hold failed after pick and again after dispatch. 50 final receipt attempts produced 1 HTTP 200 and 49 HTTP 409. Every one of 50 retries of the winner reproduced the original receipt. Tenant A remained readable. Final receipt p50 2156 ms, p95 3744 ms, last 3882 ms. |
| TR09-04 authority | Tenant A denied Tenant B detail, history, route and cursor. Tested unknown fields, CSRF, restricted stock fields, unauthorized approval, mismatched ETag, quantity limits, expired destination assignment, revoked replay, pagination, idempotency and paused writes. |
| TR09-05 atomicity | Injected failures on the second movement, command, audit and transfer outbox. Each left the original pick with zero transfer movements. Retry posted two linked issues. Protected history rejected edits. Killed verification workers before and after inbox commit, exercised wrong generation, expired lease and real Redis redelivery. Four events deduplicated without additional stock postings. |
| TR09-06 upgrade | Real PostgreSQL 17.9 from 28 migrations to 29 and repeat deploy. Prior workspace, catalog, SKU, opening projection, active, expired and converted holds preserved. Prisma validation and drift checks passed. Other suites exercised fresh databases. |
| TR09-07 browser | Production Next.js on loopback HTTPS in Chromium. Owner request, manager approval, picker dispatch, receiver split delivery, damaged arrival, manager resolution and Owner drill-through to the exact issue. Offline controls, lost committed receipt response and exact retry passed. One request confirmation took 1498 ms from the test action through visible status. Four roles, seven successful business commands, one Owner request, one lost-response recovery. No browser page errors observed. |
| TR09-08 local load | 10,000 movements on a hot SKU, 25 positions. A 25-line request through dispatch plus detail and a concurrent second-tenant read took 4204 ms. The ledger prefix query took 10.29 ms. With 10,000 transfer headers, 20 dashboard pages of 25 transfers had p50 78.69 ms and p95 85.17 ms. The isolated route index query used an Index Only Scan, 29 shared hits and 0.121 ms. Synthetic seed records are for read profiling only. |

## Browser evidence

| Stage | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Owner request | [1440 px](request-1440.png) | [768 px](request-768.png) | [390 px](request-390.png) |
| Picker dispatch | [1440 px](transit-1440.png) | [768 px](transit-768.png) | [390 px](transit-390.png) |
| Partial receipt | [1440 px](partial-1440.png) | [768 px](partial-768.png) | [390 px](partial-390.png) |
| Manager review | [1440 px](review-1440.png) | [768 px](review-768.png) | [390 px](review-390.png) |

Confirmed keyboard focus and Enter on confirmation actions, reduced motion emulation and no horizontal document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 px. Spot-checked captured layouts. Manual screen reader, full contrast measurement, translation stress, 200% zoom and physical device usability are NOT_RUN. No merchant usability result.

## Repository checks and repairs

- API and Business Web builds, 14/14 typecheck tasks, lint, dependency boundaries, transfer test ESLint, additive migration preflight, Prisma validation, contract compatibility against HEAD and origin/main, targeted static analysis, Gitleaks and whitespace checks passed. Twelve regression tests passed across inventory, imports, reservations, adjustments, counts, roles and HTTP contracts. The regression run began before the final one-piece custody refinement. The updated native test exercised that refinement.
- Initial new fixture missed an assertion import. Approval returned a server error until the finalization timestamp was explicitly typed. Web TypeScript required explicit receipt and shortage line types. Dependency lint found a model cycle, resolved by extracting transfer policy types. All affected checks were rerun.
- A stale success notice appeared after refreshing a later state. Cleared it before refresh. The expanded offline browser test first disconnected before detail loaded. Waiting for an actionable receipt button fixed the test. The 10,000-row load seed exceeded its single statement timeout. Seeding in bounded batches kept runtime limits intact.
- The working tree includes prior local milestone work. Only M03.09's tracker row is updated here. No prior item is reclassified.

## Outstanding gates and risk

Independent Security and Inventory Engineering review, Product/QA/Internal Operations acceptance, human merge authorization and RG2 remain open. No PR or reviewer assigned. G-02/G-15 capability expansion, G-03 valuation, G-04 live exception policy, G-11 capacity, G-12 retention, G-16 external validation and G-17 jurisdiction decisions remain outside this approval. Keep live transfers disabled.

Local measurements include process and DB contention. No production SLA. Review lock duration, the stock replay cost on hot SKUs and absence of an eligible two-branch reviewer before expanding. Existing approval grants support one unit per active manager role per branch and six-place quantities. Unsupported combinations fail closed. Loss and disposal require a separate decision. Full DR cutover, hosted release, reverse-route deadlock stress, exhaustive lease exhaustion, migration prefix-collision rehearsal and a simultaneous transfer-versus-count approval race remain unverified. Follow the [rollback procedure](IMPLEMENTATION_EVIDENCE.md#operations-and-rollback). M03.10 was not started.
