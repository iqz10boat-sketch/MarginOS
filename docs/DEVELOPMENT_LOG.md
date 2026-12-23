# Development Log

## 2026-12-22 — Initial foundation and SpendGuard vertical slice

- Confirmed iqz10boat-sketch/MarginOS was empty before implementation.
- Preserved the initial bootstrap commit on main and developed on feature/marginos-foundation.
- Added npm workspaces for Node/Express API, React/Vite web app and BullMQ worker.
- Added PostgreSQL schema for tenant identity, sessions, audit, idempotency, vendors, contracts/rates, PO/GRN/invoice records and reconciliation evidence.
- Added transaction-local tenant context, forced RLS and separate restricted migration/application database roles.
- Added authentication and current membership/role authorization checks.
- Added SpendGuard APIs and React record views.
- Added decimal-safe reconciliation, evidence-backed exceptions, idempotency and audit transactions.
- Added Docker Compose, CI, OpenAPI, architecture, threat-model, metric and pilot documentation.

## 2026-12-22 — Integration and matching hardening

- Added PostgreSQL-backed API integration coverage and updated CI to provision PostgreSQL 16, create restricted roles, apply migrations and run the test suite.
- Aggregated invoice quantities by PO line before checking accepted receipt capacity, avoiding repeated quantity allowance when invoice lines are split.
- Added invoice line-tax/header-tax consistency validation.
- Added an accepted-receipt-over-ordered-quantity exception.
- Currency mismatches no longer contribute a numeric exposure in a currency the platform cannot convert.
- Auth middleware now checks that the account is still active as well as the session.
- Local runtime test execution remains unavailable from this environment; use the Actions run for the exact commit.



## 2026-12-22 — OpsRadar first committed vertical slice

- Added a numbered PostgreSQL migration for append-only operational events and reviewable exception records.
- Added tenant RLS and an immutable event trigger.
- Added idempotent event intake, advisory-lock serialization by entity/correlation, 24-hour correlation lookup, deterministic rule findings, explainable review scores and human resolution audit records.
- Added authenticated event/exception APIs, React OpsRadar page, unit tests and PostgreSQL-backed integration coverage.
- OpsRadar awaits the Actions run for commit 9dc6ac9 before it can be called verified.

## 2026-12-22 — Cost Intelligence first functional vertical slice

- Added tenant-RLS tables for operational activities, direct/shared costs, budgets and immutable metric snapshots.
- Added source-key idempotency with payload conflict detection for activity and cost records.
- Added decimal-safe cost-per-completed-activity calculations with an explicit completed-only denominator.
- Added exact-currency filtering, budget variance, category contributors and source ID lineage.
- Added role-protected APIs, React workflows, unit tests and a PostgreSQL-backed integration test.
- Commit f130fb659d465c7e2dffaa10b1ba50a793118e79; Actions run 51049290410 pending.

## 2026-12-22 — Cost Intelligence hardening and CI verification

- Metric snapshot calculation now requires cost.write, not the read permission.
- Concurrent budget duplicates return a domain conflict rather than a raw database error.
- Expanded integration coverage for conflicting source IDs, budget duplication, cross-tenant metric reads and database-enforced immutable snapshots.
- GitHub Actions run 51049844097 passed 22 tests, 0 failed, 0 skipped, plus migrations, static checks and the production web build.

## 2026-12-23 — GrowthPayback React workflow

- Resumed the existing `feature/growth-payback` branch and preserved the previously committed backend/migration.
- Added the authenticated React workflow for channel/campaign setup, campaign spend, pseudonymous acquisitions, weighted attribution, monthly customer economics and metric history/detail.
- Added cohort metric calculation, formula/lineage disclosure, loading/empty/error states and role-aware write controls.
- Added route integration and responsive module styling. The backend CI run for commit 4d63030 passed 26 tests; a fresh Actions run is required for this full UI commit.


## 2026-12-23 — GrowthPayback end-to-end slice and CI verification

- Completed the authenticated React workflow for channel directory, campaigns, campaign spend, pseudonymous acquisitions, weighted attributions, monthly economics, metric calculation, saved history and snapshot detail.
- Wired the GrowthPayback route and responsive styles into the existing React workspace.
- Added HMAC-SHA-256 customer-key pseudonymisation with a tenant namespace. Production requires a dedicated `CUSTOMER_KEY_HASH_SECRET`; email-shaped key values are rejected.
- Kept decimal arithmetic exact in metric calculations and in the frontend contribution display.
- Added migration 005 to enforce append-only source rows for spend, acquisitions, attributions and monthly economics; metric runs remain immutable.
- Expanded PostgreSQL integration tests for ingestion replay/conflicts, cross-tenant isolation, pseudonym separation, list/detail APIs, invalid month values and source/snapshot mutation rejection.
- GitHub Actions run 51270554977 passed on code head b6a6a32eec9a7074b9e1d7631889e8f9962dfe38: 29 tests passed, 0 failed, 0 skipped; migrations 004 and 005 applied; static checks and the production web build passed.
- Corrected the CAC denominator edge case: CAC remains unavailable when no selected-currency spend rows exist, including when only foreign-currency spend is present.
- Documented boundaries: caller-supplied attribution weights, no clickstream inference, source acquisition deduplication remains upstream, no FX conversion and no external marketing/CRM connectors.


## 2026-12-23 — Scenario Lab first end-to-end slice

- Added migration 006 with tenant-RLS immutable scenario run snapshots.
- Added deterministic decimal.js scenario engine for growth spend/acquisition/contribution/retention assumptions and optional operating activity/unit-cost assumptions.
- Added tenant-scoped APIs to calculate, list and retrieve saved scenarios with baseline references, formula version and inherited source lineage.
- Added React Scenario Lab builder, baseline selectors, scenario comparison results and saved history.
- GitHub Actions run 51277542132 passed on commit 232d5a0bf159b8c63c2569d086807cca57f2e3d1: 32 tests passed, 0 failed, 0 skipped; migration 006 applied and frontend build passed.

## 2026-12-23 — Audit Log API and frontend

- Added tenant-scoped, permission-protected, paginated audit event search with action/resource/outcome/actor/time filters.
- Added read-only React Audit Log with metadata evidence, request IDs and pagination.
- Added an integration test for tenant isolation, filters, actor resolution and invalid date ranges. Dedicated CI verification pending.


## 2026-12-23 — Data Imports first CSV vertical slice

- Added migration 007 for tenant-scoped import batches and rows, checksum deduplication, RLS and committed batch immutability.
- Added a bounded CSV parser (1 MB / 5,000 rows), explicit allow-listed schemas and cross-field validation for Cost Intelligence activities/records, GrowthPayback spend and OpsRadar events.
- Added batch stage, list, preview and atomic commit APIs; commit delegates to existing destination domain services so their source idempotency and audit paths are preserved.
- Added Data Imports UI for dataset selection, CSV upload, row validation preview, commit and history.
- Integration coverage exercises duplicate rows, rejected batches, workspace isolation, and processing across all four datasets. Initial CI runs found and fixed an undefined decimal validator reference in both CSV schemas; latest full verification still pending.

## 2026-12-23 — Reports first immutable snapshot workflow

- Added migration 008 and tenant-RLS immutable report_runs.
- Added finance, growth, operations and workspace summaries using existing saved metrics and event/exception records.
- Added tenant-scoped create/list/detail APIs and a React report builder/history view.
- Saved report snapshots store parameters, formula version, results and explicit source lineage. No FX conversion or causal claims are made.
- Combined CI verification pending.


## 2026-12-23 — SpendGuard contract/rate integration

- Added migration 010: contracts linked to purchase orders; contract rate snapshots on PO lines; date-window overlap guard and append-only rate rows; contract status lifecycle enforcement.
- Added authenticated contract list/create, rate list/create and contract status APIs.
- Extended purchase-order creation to require an active same-vendor/same-currency contract and a rate effective on the order date; unit rate must match exactly.
- Extended PO list/detail payloads with line and contract rate provenance; reconciliation emits CONTRACT_RATE_MISMATCH with source contract-rate evidence.
- Added SpendGuard Contracts tab to create draft contracts, add rates and activate rate cards; purchase order form can select an active contract and its effective rate.
- New contract integration test covers effective date periods, overlapping rate rejection, active-state restrictions, PO rate mismatch and invoice reconciliation.
- Initial CI applied migration 010 but failed due escaped template delimiters in the new route; corrected at commit 88d50193a927bab1f31531afbeeef811d8986194. Latest verification pending.


## 2026-12-23 — SpendGuard Credit Notes

- Added migration 011 with tenant-RLS credit-note headers and lines, invoice-scoped normalized numbering and immutable posted credit records.
- Added a credit note API for listing, eligible invoice/line lookup, draft creation, detail, posting and voiding.
- Draft credits reserve original invoice-line quantity for subsequent drafts but do not affect reconciliation. Posting revalidates remaining quantity under an invoice row lock and audits the action.
- Updated invoice reconciliation's previous-billed quantity calculation to subtract only posted credit quantities.
- Added a Credit Notes UI for invoice/line selection, remaining quantity preview, draft creation, posting, voiding and ledger history.
- Added PostgreSQL integration coverage for over-credit rejection, draft-vs-posted reconciliation effect, posted immutability and tenant isolation.
- Verification pending against the latest branch head.

- Added follow-on migration 012 to prevent draft content edits during posting and block late inserts/re-parenting of credit note lines.
