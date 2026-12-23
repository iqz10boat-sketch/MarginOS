# Implementation Plan

| Milestone | Scope | Exit evidence | Status |
|---|---|---|---|
| M0 | Repository bootstrap and architecture baseline | Branch, source tree, decisions and docs | In progress |
| M1 | Runtime foundation | Compose services, config, migration, health checks, CI | Source implemented; runtime verification pending |
| M2 | Security foundation | Auth/session tests, RLS adversarial tests, CSRF, RBAC, audit | Partial implementation; tests pending |
| M3 | SpendGuard data model | Vendors, contracts/rates, PO, GRN, invoice constraints | Initial schema and API slice implemented |
| M4 | SpendGuard workflows | Partial receipt, multi-invoice allocation, duplicate detection, review history, imports | Partial; further cases/tests required |
| M5 | Cost Intelligence | Cost ingestion, allocation policy, reproducible unit economics | First API/UI slice CI-verified; broader allocation and FX features remain out of scope |
| M6 | OpsRadar | Event ingestion, deduplication, correlation, SLA exceptions | First slice CI-verified |
| M7 | GrowthPayback | Spend attribution, cohorts, retention, contribution and CAC payback | First API/UI vertical slice CI-verified in run 51270554977 (29 tests, 0 failures/skips); production connectors and touchpoint inference remain out of scope |
| M8 | Scenario Lab | Versioned assumptions, deterministic API/UI comparisons, immutable runs and source lineage | First API/UI vertical slice CI-verified in run 51314209764 (34 tests, 0 failures/skips); enhancements remain |
| M9 | Evidence Copilot | Query registry, read-only tools, evidence references, optional model adapter | First registered-query API/UI slice CI-verified in run 51316660023 (38 tests, 0 failures/skips); no model adapter |
| M10 | Imports, Executive Overview and complete web workflows | Staging, mapping, validation, atomic commit, role-filtered cross-domain overview | First four-source import slice run 51320006549 and Executive Overview run 51321848124; the MVP branch adds SpendGuard finance imports, Reports and Audit Log (run 51340257409: 54 tests, 0 failures/skips) |
| M11 | Security/quality audit | Integration, E2E, adversarial and performance reports | Initial regression coverage passed as part of run 51340257409 (54 tests, 0 failures/skips): 31 tenant-owned tables have forced RLS checks; broader endpoint, E2E, dependency and performance audit remains |
| M12 | Demonstration/pilot preparation | Synthetic connected dataset, walkthrough and pilot evidence | Two-case synthetic SpendGuard seeder, downloadable CSV templates, paid-pilot brief and outreach draft are prepared on the MVP branch. Local Docker execution, deployment, privacy/retention gates and customer validation remain pending. |

## Engineering order

1. Stabilise migrations, transaction helpers and tenant RLS.
2. Complete auth lifecycle and adversarial tests before adding more sensitive workflows.
3. Finish SpendGuard: contract-rate matching, aggregate partial receipts, multiple invoices per PO, credit notes, review concurrency and import staging.
4. Add Cost Intelligence with formulas, denominator policies, currency handling and lineage.
5. Add OpsRadar event model, idempotent ingestion, correlation and explainable exception scoring.
6. Add GrowthPayback with configurable attribution and cohort calculations.
7. Add reproducible scenario runs from immutable input snapshots.
8. Add a controlled analytics registry and optional LLM adapter.
9. Complete UI workflows, accessibility, E2E, security, performance and pilot documentation.

## Definition of done

A screen or route is not a completed feature. A workflow is complete only after request validation, server-side permission checks, tenant-scoped persistence, correct transaction semantics, evidence/audit creation, failure-path tests, frontend loading/error/empty states and documented behaviour are present.
