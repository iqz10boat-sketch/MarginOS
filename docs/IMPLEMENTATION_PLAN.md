# Implementation Plan

| Milestone | Scope | Exit evidence | Status |
|---|---|---|---|
| M0 | Repository bootstrap and architecture baseline | Branch, source tree, decisions and docs | In progress |
| M1 | Runtime foundation | Compose services, config, migration, health checks, CI | Source implemented; runtime verification pending |
| M2 | Security foundation | Auth/session tests, RLS adversarial tests, CSRF, RBAC, audit | Partial implementation; tests pending |
| M3 | SpendGuard data model | Vendors, contracts/rates, PO, GRN, invoice constraints | Contract/rate APIs and PO-line rate snapshots implemented; verification pending |
| M4 | SpendGuard workflows | Partial receipt, multi-invoice allocation, duplicate detection, review history, imports and credit notes | Contract-backed PO rate validation and draft/post credit notes added; document import adapters, review concurrency and cash/payment settlement remain |
| M5 | Cost Intelligence | Cost ingestion, allocation policy, reproducible unit economics | First API/UI slice CI-verified; broader allocation and FX features remain out of scope |
| M6 | OpsRadar | Event ingestion, deduplication, correlation, SLA exceptions | First slice CI-verified |
| M7 | GrowthPayback | Spend attribution, cohorts, retention, contribution and CAC payback | First API/UI vertical slice CI-verified in run 51270554977 (29 tests, 0 failures/skips); production connectors and touchpoint inference remain out of scope |
| M8 | Scenario Lab | Versioned assumptions and deterministic scenario comparison | First GrowthPayback + Cost Intelligence API/UI slice CI-verified; extended planning remains |
| M9 | Evidence Copilot | Query registry, read-only tools, evidence references, optional model adapter | Not started; Report snapshots are separate from Copilot |
| M10 | Imports and complete web workflows | Staging, schema validation, row preview, atomic commit and history | First CSV API/UI slice for cost activities/records, growth spend and ops events implemented; provider connectors and arbitrary field mapping remain out of scope |
| M11 | Security/quality audit | Integration, E2E, adversarial and performance reports | Partial: tenant-scoped Audit Log UI/API; broader independent review and E2E remain |
| M12 | Demonstration/pilot preparation | Synthetic connected dataset, walkthrough and pilot evidence | Not started |

## Engineering order

1. Stabilise migrations, transaction helpers and tenant RLS.
2. Complete auth lifecycle and adversarial tests before adding more sensitive workflows.
3. Finish SpendGuard: contract lifecycle and PO-time rate snapshots are implemented; continue with credit notes, review concurrency and PO/GRN/invoice import adapters.
4. Add Cost Intelligence with formulas, denominator policies, currency handling and lineage.
5. Add OpsRadar event model, idempotent ingestion, correlation and explainable exception scoring.
6. Add GrowthPayback with configurable attribution and cohort calculations.
7. Add reproducible scenario runs from immutable input snapshots.
8. Add a controlled analytics registry and optional LLM adapter.
9. Complete UI workflows, accessibility, E2E, security, performance and pilot documentation.

## Definition of done

A screen or route is not a completed feature. A workflow is complete only after request validation, server-side permission checks, tenant-scoped persistence, correct transaction semantics, evidence/audit creation, failure-path tests, frontend loading/error/empty states and documented behaviour are present.
