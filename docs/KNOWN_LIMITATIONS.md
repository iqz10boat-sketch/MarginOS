# MarginOS implementation status

Last updated: 2026-12-23

This document tracks what is actually present in the repository. A planned screen or description is not proof of an implemented workflow.

## Implemented

| Area | Current implementation | Verification boundary |
|---|---|---|
| Foundation | JavaScript npm workspaces, Express API, React/Vite, PostgreSQL, Redis/MinIO development services, BullMQ scaffold, Docker Compose and GitHub Actions | Baseline CI verified. Worker business jobs are not implemented. |
| Authentication | Argon2id, short-lived access JWTs, hashed refresh tokens, rotation/reuse-family revocation, HttpOnly refresh cookie and CSRF/origin controls | Password reset, MFA, SSO, invitations and session administration remain incomplete. |
| Multi-tenancy | Tenant-aware transaction helper, PostgreSQL RLS and server-side role/permission checks | Adversarial tenant-isolation matrix for all domains remains outstanding. |
| SpendGuard | Vendor, effective-dated contracts/rates, contract-backed PO rate snapshots, GRN/invoice reconciliation, draft/posted credit notes, posted-credit quantity deduction, evidence-backed human review | Migrations 010/011 and APIs/UI added; latest combined CI pending. Contract amendments, credit-note cash settlement, credit correction/supersession, document ingestion and PO/GRN/invoice CSV adapters remain incomplete. |
| OpsRadar | Normalized event ingestion, source idempotency, entity/correlation matching, deterministic failure/SLA/delay/idle rules, append-only event ledger, RLS, evidence and reviewer disposition | CI passed on 5d035ab9a7043130054a35da9d813b47b33afdf3. No predictive failure probability or automatic dispatch actions. |
| Scenario Lab | Deterministic sensitivity scenarios against saved GrowthPayback and optional Cost Intelligence baselines; versioned assumptions, stored results, inherited lineage and immutable snapshots; responsive React builder/history | Initial CI run 51277542132 passed 32 tests; current combined branch CI pending. Not a forecast or causal model; no currency conversion. |
| Reports | Immutable finance, growth, operations and workspace report snapshots, date-window filters, tenant-scoped history and source lineage | Initial API/UI slice added; combined full-stack CI pending. Point-in-time snapshots only, no exports/FX/causal proof. |
| Data Imports | CSV staging, allow-listed schemas for cost activities/records, growth spend and OpsRadar events, row preview/errors, source-idempotent atomic commit, tenant RLS and immutable committed batches | Initial API/UI slice added; combined full-stack CI pending. CSV only (1 MB / 5,000 rows), fixed headers, no field mapping or provider connectors; staged raw row values are retained and must be treated as sensitive. |
| Audit Log | Read-only, paginated and tenant-scoped audit event listing with actor/action/resource/time filters and metadata inspection | API/UI implementation added; full-stack CI verification pending. No event mutation routes. |
| GrowthPayback | Tenant-RLS channels/campaigns; source-idempotent spend/acquisition/monthly economics; tenant-namespaced HMAC customer pseudonyms; caller-supplied weighted attribution; CAC, contribution, recorded retention, coverage and payback snapshots; append-only source ledger; immutable metric runs; authenticated React workflow | Actions run 51270554977 passed on head b6a6a32eec9a7074b9e1d7631889e8f9962dfe38: 29 tests passed, 0 failed, 0 skipped; migrations 004 and 005 applied; static checks and production web build passed. Attribution is not causal; touchpoints are not inferred; acquisition-event deduplication is upstream; selected spend window is a simplifying policy; no FX or live source connectors. |
| Cost Intelligence | Source-identified activities, direct/shared cost records, completed-activity cost metric, budget comparison, immutable metric snapshots and React workflow | CI passed on commit aa252b748cd227f17a59c372ac6839486d56a5 (22 tests passed). First release supports completed_activities allocation only; no FX conversion or causal cost analysis. |
| Synthetic demo script | Local SpendGuard-only seeder and walkthrough | Not run against a local stack; does not seed other modules. |

## Planned, not yet implemented

- Evidence Copilot
- Executive Overview
- Evidence Copilot model integration, report file export, external connectors, tenant/user administration and settings management.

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
