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

Scenario Lab commit `232d5a0bf159b8c63c2569d086807cca57f2e3d1` passed GitHub Actions run [51277542132](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51277542132).

- 32 tests passed; 0 failed; 0 skipped.
- Applied migration `006_scenario_lab`.
- Unit tests covered deterministic growth and cost sensitivities, retention clamping and unavailable baseline values.
- PostgreSQL integration combined a saved GrowthPayback metric and Cost Intelligence metric, verified projected CAC/contribution/operating cost, cross-tenant baseline and run isolation, scenario history/detail, and immutable scenario snapshots.
- Static checks and the React/Vite production build passed.
- Audit Log code and UI are being added after this run and require a later dedicated CI run.


## Scenario Lab, Audit Log, Data Imports and Reports

- Scenario Lab initially passed run 51277542132: 32 tests, 0 failed, 0 skipped; migration 006 applied.
- Audit Log API/UI and Data Imports API/UI were added on the stacked `feature/scenario-lab` branch. Data Imports added migration 007 and covers staged CSV parsing, schema and row validation, immutable committed batches, source idempotency and atomic calls through four existing domain services.
- Reports added migration 008 for immutable tenant-scoped report snapshots aggregating Cost Intelligence, GrowthPayback and OpsRadar evidence.
- The latest combined branch head requires a fresh CI run after the import/report integration fixes. Do not consider Audit Log, Data Imports or Reports verified until that run is green.


## SpendGuard contract/rate-card enforcement

- Added migration `010_contract_rate_enforcement` for optional contract linkage on purchase orders, rate snapshots on PO lines, non-overlapping rate windows, append-only rate rows and contract status transitions.
- Added contract CRUD/rate APIs, rate-card management UI and PO contract/rate selection.
- Added a PostgreSQL integration test covering rate effective dates, overlap rejection, activation, PO rate mismatch rejection, invoice contract-rate mismatch evidence and tenant isolation.
- The first run applied migration 010 but failed test module import because of escaped SQL template delimiters in the new contract route. The delimiters were corrected; verification must be based on the subsequent run.


## Credit Notes

- Migrations `011_credit_notes` and `012_credit_note_immutability_hardening` add tenant-RLS credit-note headers/lines, invoice-scoped numbering, draft reservation, posted quantity deductions, content immutability, and database-enforced posted/void line rules.
- Integration coverage verifies source invoice setup, draft reservation, over-credit rejection, no reconciliation effect before posting, posted quantity deduction from future billed-quantity calculations, posted header/line immutability and tenant isolation.
- Latest combined CI run required after these changes; report its final result from the actual branch-head Actions run.
