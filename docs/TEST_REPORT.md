# Test and Verification Report

## Foundation and SpendGuard

GitHub Actions run 51044450117 passed on the original baseline. It ran 12 tests with no failures or skips, applied migration 001_initial, then completed static checks and the frontend build.

## OpsRadar

GitHub Actions run 51048494164 passed on commit 5d035ab9a7043130054a35da9d813b47b33afdf3.

- 17 tests passed; 0 failed; 0 skipped.
- Applied migration 002_opsradar.
- PostgreSQL integration exercised event ingestion, duplicate replay, conflicting source payload, correlation, tenant isolation, evidence, human resolution and append-only enforcement.
- Static checks and the React production build passed.

## Cost Intelligence

Source tests added at commit f130fb659d465c7e2dffaa10b1ba50a793118e79.

- Unit tests cover exact currency inclusion, completed-only denominator, budget variance, foreign-currency exclusion and zero-denominator handling.
- PostgreSQL integration covers activity creation, direct/shared cost ingestion, idempotent replay, budget creation and persisted metric lineage.
- Actions run 51049290410 passed 21 tests on the initial implementation. Hardening commit aa252b748cd227f17a59c372ac6839486d56a5a5 passed Actions run 51049844097: 22 passed, 0 failed, 0 skipped. The current run applied migration 003_cost_intelligence, checked cross-tenant metric isolation and immutable-snapshot enforcement, then passed static checks and the frontend production build.

## GrowthPayback

GrowthPayback code head `b6a6a32eec9a7074b9e1d7631889e8f9962dfe38` passed GitHub Actions run [51270554977](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51270554977).

- 29 tests passed; 0 failed; 0 skipped.
- Applied migrations `004_growth_payback` and `005_growth_payback_immutability`.
- Integration coverage exercised source replay/conflict semantics for spend, acquisition and monthly economics; tenant-namespaced HMAC customer-key storage; email-shaped customer-key rejection; attribution constraints; list/detail endpoints; cross-tenant reads and campaign links; exact metric calculations; invalid month rejection; immutable metric snapshots; and database-enforced append-only source records.
- Unit tests cover CAC/contribution/retention/coverage denominator differences, negative contribution payback handling, missing economics versus churn, fractional attribution, zero-acquisition cohorts and CAC remaining unavailable when no spend exists in the selected currency.
- Static checks and the React/Vite production build passed.
- This is a first vertical slice, not production certification. It does not infer touchpoints, deduplicate separate acquisition source events by customer key, perform FX conversion, or connect to external marketing/CRM providers.

## Remaining validation

- Broader tenant-isolation read/write/update/delete and pooled-connection reuse tests.
- Reviewer concurrency, worker retry/dead-letter, CSV parser, browser E2E, load, dependency and secret-scanning tests.
- No performance, production-readiness or security-certification claims are made.


## Scenario Lab

The connected Scenario Lab implementation is on `feature/scenario-lab-complete`.

- Unit tests cover Decimal-based growth/cost sensitivity, unavailable denominators, baseline payback and retention bounds.
- PostgreSQL integration coverage exercises the end-to-end GrowthPayback/Cost Intelligence baseline path, saved scenario list/detail, cross-tenant isolation and database-enforced immutable snapshots.
- Final feature head `4a9f561cbdcafc595a85f633db9b3cec3c148ff0` passed GitHub Actions run [51314209764](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51314209764). The full suite reported 34 passed, 0 failed and 0 skipped. CI applied migrations 001–006, including `006_scenario_lab`, then passed API static checks and the React production build. The Vite build emits a 662.66 kB minified main JS chunk warning; code splitting remains a performance follow-up.

## Evidence Copilot

The first Evidence Copilot slice adds fixed-query intent routing and a PostgreSQL-backed workflow.

- Unit coverage verifies supported intent routing, refusal of ambiguous/arbitrary SQL prompts and permission-filtered capabilities.
- PostgreSQL integration covers an OpsRadar exception queried through Copilot, zero-row isolation for a second tenant, source evidence links, and audit logging of intent/result counts without storing the raw question.
- GitHub Actions run [51316660023](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51316660023) passed 38 tests, 0 failed, 0 skipped; migrations, static checks and the React production build passed. This release has no model provider or LLM-generated arithmetic.


## Data Imports

The Data Imports first slice adds CSV parser and service-integration coverage.

- Unit tests cover BOM/CRLF, quoted commas, escaped quotes, multiline fields, malformed quotes, duplicate headers, header-only uploads, row-width mismatch, cell size, domain validation, intra-file duplicate IDs, OpsRadar JSON attributes and source-role permissions.
- PostgreSQL integration covers staging, row preview, same-file replay, tenant isolation, domain reference failures, full-batch rollback, successful commit, committed-batch replay, target IDs, audit events and committed-row immutability.
- GitHub Actions run [51320006549](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51320006549) passed 45 tests, 0 failed, 0 skipped; migration 007, static checks and the React production build passed.


## Executive Overview

The first Executive Overview slice adds read-only, role-filtered cross-domain aggregation.

- Unit tests cover the current role-to-section and import-source visibility mapping.
- PostgreSQL integration verifies filtered sections after a membership role change, import counts restricted to readable source types, operational summary counts and tenant isolation across two workspaces.
- Pull request CI run [51321848124](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51321848124) passed 47 tests, 0 failed, 0 skipped. The merged main-branch run [51322122352](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51322122352) also passed 47 tests and the production build.


## M11 Security and Quality Gate

The first adversarial regression slice passed GitHub Actions run [51329582575](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51329582575) on feature head `d2b5a84d6fe17081539928b7905059e296489005`.

- 49 tests passed; 0 failed; 0 skipped.
- Migrations 001–007 applied under the separate migrator login.
- PostgreSQL integration verified the API runtime role is neither superuser nor BYPASSRLS and does not own protected tenant tables.
- All 30 tenant-owned relations from migrations 001–007 were checked for both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY.
- Cross-tenant vendor reads returned no rows; cross-tenant writes were rejected by PostgreSQL RLS.
- A physical pooled connection was reused across tenant A, unscoped and tenant B transactions; transaction-local tenant/user context did not leak.
- The API rejected missing/malformed access tokens, reflected live role changes and disabled membership without relying on stale JWT roles, rejected missing CSRF and foreign Origin, and revoked a refresh-token family after concurrent reuse.
- API static checks and the React/Vite production build passed. Vite continues to warn that a minified JS chunk exceeds 500 kB.

This is regression coverage, not an independent penetration test or security certification. The full endpoint/object authorization matrix, browser E2E, CSP deployment review, shared multi-instance rate limiting, dependency/secret scanning, fuzzing, load and failover testing remain outstanding.


## SpendGuard finance source imports, reporting and audit

The MVP branch adds four linked SpendGuard CSV source types to Data Imports: vendors, purchase orders, goods receipts and supplier invoices. Stable source IDs connect imported vendor/PO/receipt/invoice records; PO line IDs are carried into receipt and invoice rows. A source mapping is tenant-scoped, payload-hashed and append-only. A changed payload on a previously used source ID is rejected rather than silently overwriting the source history.

- Unit coverage verifies nested JSON line parsing, line ID uniqueness, invoice line/header arithmetic, currency code checks and downloadable example CSV templates.
- PostgreSQL integration imports a vendor, PO, GRN and invoice in dependency order, then runs reconciliation and checks rate and accepted-quantity discrepancy findings. The test also rejects mutation/deletion of the source mapping rows.
- A second PostgreSQL integration test verifies the SpendGuard report totals/exposure, audit event filtering, tenant isolation and role denial for viewers.
- The combined feature branch passed GitHub Actions run [51340257409](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51340257409): 54 tests passed, 0 failed, 0 skipped; migrations 001–008, API static checks and React production build passed.
- The synthetic demo seeder creates a matched control invoice and an exception case through the staged imports workflow. CI syntax-checks the seeder; it has not yet been executed against a local Docker stack.

The build still warns about a minified JavaScript bundle chunk larger than 500 kB. No production deployment, customer data processing, business savings, fraud detection or paid customer validation is claimed.
