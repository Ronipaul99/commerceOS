# MF.03 — Future customer checkout and channel experience | UNIFIED EXECUTION PROMPT

**Pack:** Amibey BusinessOS v3.4  ·  **Order:** 123/123  ·  **Milestone:** MF  ·  **Risk:** DEFERRED — design only after separate future authorization

**Requirement trace:** `15.4 STR-F02; INT-009`  ·  **Previous:** `MF.02`  ·  **Next step:** manual approval, never automatic.

> Execute **this one work item only**: Design → Implement/Produce → Test → Verify → Evidence. This file is an invocation-ready prompt, not itself proof the product exists.

## 0. Mandatory source and repository preflight

1. Read `MASTER_BLUEPRINT.md` (v3.4, binding), `SCOPE_AND_EVIDENCE_POLICY.md`, `AGENTS.md`, `ENGINEERING_EXECUTION_ROADMAP.md`, `WORK_ITEMS.csv`, `MILESTONE_GATES.md`, `TECHNOLOGY_DECISIONS.md`, and already approved ADRs. Inspect relevant current code and tests. If a source is absent or conflicts, **STOP**.
2. Find exact row `MF.03` in `WORK_ITEMS.csv`; trace its requirements, prerequisites and milestone gate. Check the real current repository state, work-item tracker and prior accepted features; do not assume any prior implementation has happened.
3. Use fictional synthetic Tenant A/B organizations only. No reference merchant, sector-specific workflow, real customer data, interview, approved market/industry law, business operating hours or signoff may be invented. Generalizable business configuration takes precedence over legacy examples. Capabilities beyond stock-led commerce require explicit G-02/G-15/G-17 approval.
4. Preserve locked NestJS/TypeScript, PostgreSQL/Prisma, Redis/BullMQ, modular-monolith, outbox/inbox, tenant isolation and typed REST/OpenAPI patterns. UI/testing/provider selections that are merely proposed require ADR-024/G-18 approval before use.

### Existing-repository checkpoint preflight (M02 transition)

This item remains deferred. The M02 transition does not authorize storefront implementation; retain original future-scope gate.

## 1. EXACT feature contract — what to deliver

**Feature objective:** Future customer checkout and channel experience.

**Required implementation behavior from roadmap:** Build storefront search/cart/PDP, quote/hosted tokenized payment, delivery/tax, guest/customer identity, order/status/return portal only on approved future scope.

**Data / API / event / screen deliverables:** Customer-facing site consumes public/partner business APIs.

**Security / reliability / scalability focus:** Server reprices/locks stock, prevents fraud, tenant isolates storefront sessions, no raw card storage.

**Acceptance evidence:** Dedicated checkout performance/security and payment certification before release.

**End-to-end main scenario:** Specify eventual checkout/channel contract and customer journey without shipping it.

**Mandatory adverse/failure scenario:** No merchant browser secrets, stock/payment authority or live checkout endpoint.

**Domain-specific additional contract:** Derive and document the complete typed, tenant-safe data/API/UI contract from this feature and its master requirement IDs. Treat unstated tax, money, service-item and provider behavior as decision gates, not opportunities to invent policy.

## 1A. Product and operational acceptance overlay (PROD-034)

**Module trace:** `F01` · **Feature:** Future customer checkout and channel experience · **Legacy trace:** `15.4 STR-F02; INT-009`. Read master §0.2, [operational UX](../../../../docs/product/PROACTIVE_OPERATIONS_AND_UX.md), [feature inventory](../../../../docs/product/MASTER_FEATURE_INVENTORY.md) and the applicable [ADS amendment](../../../../docs/design/PRODUCT_UX_AMENDMENT.md).

Deferred contract only; no storefront runtime or customer-facing implementation. Preserve native core authority and approval boundary.

In Phase A record persona, business outcome, default vs advanced path, human/system/approval responsibility, source command/event, next action and error recovery where applicable. In Phase C verify observable completion, required handoffs, duplicate/retry protection, permitted scope, clarity of failure and existing exact feature acceptance. Record observed usability measures or NOT_RUN; no invented merchant results. For documentation/assurance/future items, remain within their original allowed activity. Preserve exact risk gate, work-item ID, contracts, order, evidence and stop condition. New scope remains pending; do not implement it merely because the product direction mentions it.

## 2. Phase A — design the complete vertical behavior

Create `docs/features/MF.03/DESIGN.md` with precise, reviewable details (use `NOT_APPLICABLE` only with explanation):

1. **Scope and boundaries:** Actor stories, allowed business configurations, explicit supported vs unsupported item/channel types, business outcome, dependencies and feature entitlements. Workflows are hypothetical until externally validated.
2. **Primary and alternate journeys:** UI and API command sequence, state transitions, actor role/branch restrictions, validations, cancellations, partial states, reversals, approvals, retries, empty/error/permission UX, mobile responsiveness and accessibility.
3. **Domain ownership:** command and query owners, no cross-module private-table writes, legal invariant tables, events produced/consumed, consistency and eventual-read freshness rules.
4. **Persistence:** concrete proposed tables/fields/types, tenant-safe foreign keys, uniqueness/checks, indexed queries, decimal-quantity/currency-exponent math, optimistic/row-lock transaction choices, migration/backfill/rollback plan; do not create unused future tables.
5. **Contracts:** exact path/method and request/response/error schemas for required REST/OpenAPI routes; generated client impact, pagination, idempotency/version conflict and scoped input validation. Show examples and invalid cases; no speculative public API.
6. **Security and privacy:** tenant, branch, actor, resource and field permission matrix; BOLA/BFLA/IDOR, CSRF where relevant, mass assignment, webhook signature, encrypted secrets/private files, abuse/rate limiting, sensitive audit/logging and least privilege.
7. **Scale and recovery:** expected access pattern and hypothetical load profile, hot rows, indexes/query plans, concurrency contention, queue retry/dead-letter/replay and backpressure, timeout budgets, tenant fairness, exact consistency expectations and failure compensation.
8. **Verification plan:** runnable test case IDs, input fixtures/commands, deterministic expected outcomes for the main and adversarial scenarios, unit + real Postgres + contract + UI E2E + concurrency/fault/load/security as applicable; indicate what is blocked by tooling.
9. **Operations:** structured redacted logs, correlation IDs, metrics, alerts, access-controlled admin actions, rollout/feature flags, disaster/migration recovery, runbook and cost notes.
10. **Decision log:** classify each issue CONFIRMED / PROPOSED / BLOCKED with GATE/ADR owner and evidence. Do not turn a hypothesis into an approved policy. Summarize design tradeoffs.

**AUTOMATION CONTROL:** If blockers are absent, proceed between phases in one agent execution; do not autonomously merge or start the next work item.

## 3. Phase B — implement or produce exactly this work item

DO NOT IMPLEMENT. Generate a future capability contract proposal and risk/dependency analysis only. No storefront runtime, page builder, public checkout, theme editor or publish pipeline. Mark DEFERRED and stop unless the founder explicitly starts a separate storefront program.

Use these workstream specifics to prevent shallow implementation:

- **Business scenario:** actually exercise "Specify eventual checkout/channel contract and customer journey without shipping it" end-to-end through the appropriate UI, API, worker or operator interface when technically applicable.
- **Negative scenario:** construct an automated/recorded assertion for "No merchant browser secrets, stock/payment authority or live checkout endpoint"; a passing happy path alone is insufficient.
- **Contracts/UX:** implement the scoped feature contracts, data/UI deliverables and all meaningful success, loading, partial, empty, stale, conflict, forbidden and failure states; explain N/A for non-UI items.
- **Persistence and correctness:** transactionally protect authoritative stock/money/tenant transitions; distinguish authoritative records from derived projections; document repeatable migrations and replay behavior where relevant.
- **Scope discipline:** do not add native storefront, unapproved non-stock/services, external catalog/OMS integrations, statutory formulas, unverified financial capture or undeclared third-party provider dependencies.
- **Traceability:** update only this feature's relevant OpenAPI/schema/docs/tests and tracker references; prefer a single reviewable PR, or numbered dependent PRs with one coherent acceptance gate.

## 4. Phase C — run actual tests, repair, independently challenge

Run all available applicable checks, fixing failures within authorized scope. Check: TypeScript strict and lint; unit; contract schema; real PostgreSQL migrations and integration; Tenant A/B isolation; branch and resource permissions; concurrency/replay/idempotency; API E2E and accessible UI; security scans; queue failure/recovery; load profile and query plan when relevant. For planning/audit tasks, run document consistency, traceability and actual review controls instead.

Required feature-specific proof:
- **Positive:** Specify eventual checkout/channel contract and customer journey without shipping it.
- **Negative:** No merchant browser secrets, stock/payment authority or live checkout endpoint.
- **Invariants:** explicitly assert relevant quantity/money/state constraints; absence of cross-tenant leakage; replay cannot double-apply an authoritative change; no unapproved operation can mutate restricted data.
- **Performance:** use recorded configuration and measurements, not fabricated p95, throughput, production bills or SLAs; define a blocked state where environment is unavailable.
- **Independent review:** recommended. Final human code review always required before merge and release.

Record exact commands run and relevant results, including failures, SKIPPED/NOT_RUN suites, environment, commits/PRs and gaps. Generated tests without execution are **not** evidence.

## 5. Deliverable evidence and stop conditions

Save `docs/features/MF.03/DESIGN.md`, `IMPLEMENTATION_EVIDENCE.md` (or `PLANNING_EVIDENCE.md`), `VERIFICATION.md`, and any approved ADR amendments. Report a concise table: requirement IDs; files changed; DB/API/UI/event impact; security checks; named actual tests/results; measured performance; blocked decisions; risk; rollback; reviewer/PR link; evidence links.

**Final status:** `PASS_REVIEW_REQUIRED`, `BLOCKED`, or `FAIL` (for deferred `MF.03` use `DEFERRED`). No invented PASS, approver, PR, external customer feedback, production release or tenant data. Never start `another feature` automatically. Human approval/merge and actual gate evidence come first.
