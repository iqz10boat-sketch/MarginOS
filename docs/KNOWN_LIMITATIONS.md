# MarginOS implementation status

Last updated: 2026-12-23

This document tracks what is actually present in the repository. A planned screen or description is not proof of an implemented workflow.

## Implemented

| Area | Current implementation | Verification boundary |
|---|---|---|
| Foundation | JavaScript npm workspaces, Express API, React/Vite, PostgreSQL, Redis/MinIO development services, BullMQ scaffold, Docker Compose and GitHub Actions | Baseline CI verified. Worker business jobs are not implemented. |
| Authentication | Argon2id, short-lived access JWTs, hashed refresh tokens, rotation/reuse-family revocation, HttpOnly refresh cookie and CSRF/origin controls | Password reset, MFA, SSO, invitations and session administration remain incomplete. |
| Multi-tenancy | Tenant-aware transaction helper, PostgreSQL RLS and server-side role/permission checks | Forced-RLS/runtime-role, cross-tenant read/write, pooled-context reset, live-membership and refresh-concurrency checks passed in Actions run 51340257409 (54 tests, 0 failures/skips); the forced-RLS audit covers 31 tenant-owned relations across migrations 001–008. Full resource-by-resource read/write/delete/export matrix, broader role combinations, E2E, dependency/secret scanning and independent review remain outstanding. |
| SpendGuard | Vendor, PO, GRN and invoice workflows; partial receipts; decimal-safe validation; idempotent reconciliation; evidence-backed exceptions; human review and audit | Contract/rate-card lifecycle, credit notes, document ingestion and PO/GRN/invoice CSV adapters remain incomplete. |
| OpsRadar | Normalized event ingestion, source idempotency, entity/correlation matching, deterministic failure/SLA/delay/idle rules, append-only event ledger, RLS, evidence and reviewer disposition | CI passed on 5d035ab9a7043130054a35da9d813b47b33afdf3. No predictive failure probability or automatic dispatch actions. |
| Executive Overview | Authenticated React dashboard and tenant-scoped read-only API; per-role domain filtering; separate invoice/operational exception panels; detected exposure grouped by currency; recent cost/growth snapshots, scenarios and import status | GitHub Actions run 51321848124 passed 47 tests (0 failures/skips); latest main run 51322122352 also passed 47 tests. Uses existing evidence only; no cross-currency totals, new financial calculations, forecasts, causal inference or write actions. |
| Data Imports | Eight registered CSV types (OpsRadar event, Cost activity, Cost record, GrowthPayback spend, SpendGuard vendor, PO, goods receipt and invoice); strict row validation; staged previews; tenant/source-scoped content hash; explicit atomic commit via existing domain services; source idempotency; append-only committed batches | Actions run 51340257409 passed: 54 tests, 0 failures/skips; migrations 001–008, static checks and production build passed. Direct JSON transport only; no object-storage uploads, async jobs, in-place correction, acquisition/economics imports or external connectors. |
| Evidence Copilot | Authenticated React question workflow; deterministic intent routing; five fixed read-only query templates plus permission-filtered evidence overview; tenant-scoped results; append-only query audit metadata; source references and module links | Actions run 51316660023 passed: 38 tests, 0 failures/skips. No LLM connector, arbitrary SQL, conversational memory, streaming or generated calculations. Ambiguous questions are rejected. |
| Scenario Lab | Tenant-scoped baseline discovery, deterministic growth/cost sensitivity calculations, authenticated React workflow, immutable scenario runs and source lineage | GitHub Actions run 51314209764 passed on feature head 4a9f561cbdcafc595a85f633db9b3cec3c148ff0: 34 tests, 0 failures/skips; migrations 001–006, static checks and production web build passed. Deterministic simulations are not forecasts or causal estimates. |
| GrowthPayback | Tenant-RLS channels/campaigns; source-idempotent spend/acquisition/monthly economics; tenant-namespaced HMAC customer pseudonyms; caller-supplied weighted attribution; CAC, contribution, recorded retention, coverage and payback snapshots; append-only source ledger; immutable metric runs; authenticated React workflow | Actions run 51270554977 passed on head b6a6a32eec9a7074b9e1d7631889e8f9962dfe38: 29 tests passed, 0 failed, 0 skipped; migrations 004 and 005 applied; static checks and production web build passed. Attribution is not causal; touchpoints are not inferred; acquisition-event deduplication is upstream; selected spend window is a simplifying policy; no FX or live source connectors. |
| Cost Intelligence | Source-identified activities, direct/shared cost records, completed-activity cost metric, budget comparison, immutable metric snapshots and React workflow | CI passed on commit aa252b748cd227f17a59c372ac6839486d56a5 (22 tests passed). First release supports completed_activities allocation only; no FX conversion or causal cost analysis. |
| Synthetic demo script | Creates one vendor, two POs, two GRNs and two invoices, including a matched control and a review case; prints report summary | Static-checked in CI; not yet executed against a local Docker runtime. Uses synthetic data only. |

## Pilot branch extensions CI-verified on feature branch

- Four SpendGuard source imports extend the import registry to eight types, preserve vendor/PO/GRN/invoice source lineage, verify invoice line totals and currency against the PO, and use append-only tenant-scoped source mappings.
- SpendGuard Reports exposes a paginated exception register and per-currency detected exposure; Audit Log is a read-only, permission-gated view.
- GitHub Actions run 51340257409 passed the combined branch: 54 tests, 0 failures, 0 skips; migrations 001–008, API static checks and the web production build passed.
- These changes remain on `feature/mvp-shadow-mode-pilot` until reviewed and merged. This is not a production deployment or customer validation.

## Planned, not yet implemented

- Reports, audit-log browser, tenant/user administration and settings management.

## Verification status

- GrowthPayback head ac686de5df269945b47ab4f1250ab0470745f10f passed Actions run 51270109728: 28 tests passed, 0 failed, 0 skipped; migrations 004 and 005 applied, source-row append-only triggers and immutable metric snapshots were exercised, then static checks and the production React build passed.
- Actions run 51044450117 passed the original SpendGuard baseline.
- Actions run 51048494164 passed 17 tests (17 passed, 0 failed, 0 skipped), applied migration 002_opsradar and completed static checks/frontend build.
- Cost Intelligence code commit f130fb659d465c7e2dffaa10b1ba50a793118e79 passed Actions run 51049290410 (21 tests). Hardening commit aa252b748cd227f17a59c372ac6839486d56a5a5 passed Actions run 51049844097 (22 tests, 0 failures, 0 skips), including cross-tenant metric isolation and immutable snapshot checks.

## Production readiness

MarginOS is an engineering build, not a production-certified finance or operations system. GrowthPayback's HMAC customer-key digest is pseudonymous data, not anonymous data. A governed retention schedule, data-subject erasure workflow, source correction/supersession workflow and backup expiry process are not implemented; do not ingest real customer data until these controls are designed and approved. Before real company data or a pilot:

1. Complete all domain workflows and failure-path tests.
2. Run adversarial tenant-isolation, concurrency and pooled-connection tests for every domain.
3. Perform independent security review and validate retention/privacy controls.
4. Validate finance/operations formulas against authorised source data and domain owners.
5. Complete object storage, async workers, reporting, backup/restore, monitoring and incident response.
6. Conduct an approved pilot with measured baselines before making value claims.

No claim of zero vulnerabilities, verified business savings, Rentomojo integration or production scale is made.
