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


## 2026-12-23 — Scenario Lab end-to-end completion increment

- Mounted the Scenario Lab API router and added a tenant-scoped baseline endpoint for GrowthPayback and Cost Intelligence metric runs.
- Normalised create/list/detail response contracts and retained immutable run assumptions, results, formula versions and source lineage.
- Corrected role permissions so scenario authors can read their runs and read-only reviewers can inspect them without write access.
- Replaced the Scenario Lab placeholder with a React workflow to select baselines, change bounded assumptions, save simulations and inspect baseline-versus-simulated results.
- Added decimal-engine unit tests and PostgreSQL integration coverage for scenario calculations, baseline discovery, tenant isolation and append-only persistence.
- GitHub Actions run 51314209764 passed on final feature head 4a9f561cbdcafc595a85f633db9b3cec3c148ff0: 34 tests passed, 0 failed, 0 skipped; migrations 001–006 applied; static checks and the React production build passed. Vite reported a 662.66 kB minified main JS chunk, so route-level code splitting remains a frontend performance follow-up. This is not production certification.


## 2026-12-23 — Data Imports first end-to-end vertical slice

- Added migration 007 for tenant-scoped import batches and per-row staging records, content-hash uniqueness, row-count invariants, forced RLS and mutation/deletion guards for committed batches.
- Added a bounded CSV parser for BOM, CRLF/LF, escaped quotes, quoted commas and multiline cells, with file/row/column/cell limits.
- Added four explicit templates: OpsRadar event, Cost Intelligence activity, Cost Intelligence cost record and GrowthPayback spend.
- Added row-by-row validation and preview. Duplicate source identifiers within one upload are flagged before commit.
- Added staging, detail, listing and commit endpoints. Commit calls existing domain services using the same tenant transaction, so one bad reference or domain conflict rolls back the complete batch.
- Added a React staging workflow with template column guidance, history, SHA-256 identity, preview errors and explicit commit action.
- GitHub Actions run 51320006549 passed on feature head 13e69163d838d64599e0d4a0a46a18794e16c971: 45 tests passed, 0 failed, 0 skipped; migration 007_data_imports applied; static checks and the React production build passed. The PL/pgSQL trigger was split by table type after the first integration run exposed a record-field mismatch. The Vite build reports a main chunk over 500 kB; route-level code splitting remains a performance follow-up. Invoice/PO/GRN, acquisition/economics and external provider imports remain out of scope.


## 2026-12-23 — Executive Overview first vertical slice

- Added authenticated read-only `GET /api/v1/overview`. Each domain query is gated by the current membership role's read permission.
- Added SpendGuard counts, open invoice exception details and detected exposure grouped by currency; OpsRadar event/finding summaries; saved Cost Intelligence and GrowthPayback snapshots; immutable Scenario Lab history; and permission-filtered import status.
- Added a React executive dashboard with separate domain panels, latest evidence records, links to source modules, loading/error/empty states and explicit interpretation boundaries.
- Added unit coverage for role-to-section mapping and PostgreSQL integration coverage for tenant isolation, import source visibility and current-membership role changes.
- Pull request CI run 51321848124 passed 47 tests, 0 failed, 0 skipped; merged main run 51322122352 also passed 47 tests. The overview does not combine currencies, create new financial calculations, forecast outcomes or claim causal impact.


## 2026-12-23 — M11 security and quality regression increment

- Added PostgreSQL-backed assertions that the API runtime role is neither superuser nor BYPASSRLS, does not own tenant tables, and all 30 tenant-owned relations enable and FORCE row-level security.
- Added cross-tenant read and write denial checks and a physical pooled-connection reuse test proving transaction-local tenant/user context is cleared after commit.
- Added API tests for missing/malformed tokens, live membership role/status changes taking effect without trusting stale JWT permissions, and refresh CSRF/Origin rejection.
- Added a concurrent refresh-token replay test to verify reuse revokes the token family, including the token created by the winning rotation.
- GitHub Actions run 51329582575 passed on feature head `d2b5a84d6fe17081539928b7905059e296489005`: 49 tests, 0 failures/skips; migrations 001–007, static checks and the production build passed. This is regression coverage, not a penetration test or production security certification.


## 2026-12-23 — SpendGuard shadow-mode MVP increment

- Extended Data Imports from four to eight registered source types with SpendGuard vendor, purchase order, goods receipt and invoice imports.
- Added tenant-scoped source ID mappings with payload-hash conflict handling and database-enforced append-only mutation guards; added stable PO source line IDs and invoice-vs-PO currency matching.
- Added downloadable example CSVs and a UI dependency-order hint (vendor → PO → GRN → invoice).
- Added tenant-scoped SpendGuard reporting with counts, a paginated exception register and detected exposure grouped by currency; added a permission-gated, read-only audit browser.
- Replaced the SpendGuard-only demo seeder with a synthetic two-case flow: one matched control invoice and one invoice requiring human review.
- Added a customer-facing paid-pilot brief, outreach email draft, pilot scorecard and runbook.
- GitHub Actions run 51340257409 passed on feature head d24bcdf7ba39b651930787ca4ae4779e164e35df: 54 tests, 0 failures/skips; migrations 001–008, API checks and production build passed. The Vite large-chunk warning remains.
- Local Docker execution, deployment, independent security review, retention/deletion controls and customer validation remain pending. No Rentomojo data or integration was used.
