# API Contracts — v1

All routes are prefixed with /api/v1. JSON success bodies are { data, requestId }; errors contain error.code, a human-readable message and optional validation details. Authenticated routes require a bearer access token. Refresh/logout also require the CSRF cookie value in X-CSRF-Token.

## Authentication

| Method | Route | Purpose |
|---|---|---|
| POST | /auth/register | Create a tenant and first owner (controlled local signup only) |
| POST | /auth/login | Verify credentials and create session |
| POST | /auth/refresh | Rotate refresh token and issue short-lived access token |
| POST | /auth/logout | Revoke current refresh session |
| GET | /auth/me | Return current user and tenant role |

## Executive Overview

| Method | Route | Permission | Purpose |
|---|---|---|---|
| GET | /overview | Authenticated; each section filtered by its domain read permission | Return a tenant-scoped summary of the business domains the current role may read |

### Executive Overview semantics

- The response includes only sections the current role may read: SpendGuard, OpsRadar, Cost Intelligence, GrowthPayback, Scenario Lab and Data Imports.
- The server reads existing domain counts, open exception queues and saved metric snapshots. It does not calculate or infer new financial metrics.
- Detected invoice exposure is grouped by reconciliation currency. Different currencies are not added together or converted.
- Cost and GrowthPayback values remain individual saved snapshots with their periods, currencies and formula versions. Snapshots are not aggregated across unlike periods or currencies.
- Scenario values are labelled what-if simulations. Import status counts and batch history include only source types readable by the caller.
- The route is read-only and does not mutate source records.

## SpendGuard

| Method | Route | Permission | Purpose |
|---|---|---|---|
| GET/POST | /vendors | spend.read / spend.write | List/create vendors |
| GET/POST | /purchase-orders | spend.read / spend.write | List/create POs and their lines |
| GET/POST | /goods-received | spend.read / spend.write | List/create GRNs and receipt lines |
| GET/POST | /invoices | spend.read / spend.write | List/create invoice records |
| POST | /invoices/:invoiceId/reconcile | spend.review | Deterministic matching; requires Idempotency-Key |
| GET | /reconciliations/:runId | spend.read | Fetch run and exception evidence |
| POST | /reconciliation-exceptions/:exceptionId/resolve | spend.review | Record a resolution note and reviewer identity |

## Reconciliation semantics

- Duplicate invoices are blocked at persistence time by a tenant/vendor/normalised-number unique index.
- PO rate is the agreed rate baseline in this first increment; contract rate-card matching is not yet wired.
- Accepted GRN quantities are summed across non-void receipts. Prior invoiced quantities for the PO line are subtracted to calculate remaining accepted quantity.
- Quantity above remaining accepted quantity and rate variance beyond 0.01 are recorded as exceptions. Multi-currency conversion is not supported; currency mismatch is flagged.
- A run's exposure is a detected amount for review, not confirmed loss or recoverable savings.
- A reconciliation never changes invoice approval/payment state. Human review is required.

## GrowthPayback

| Method | Route | Permission | Purpose |
|---|---|---|---|
| GET/POST | /growth/channels | growth.read / growth.write | List/create marketing channels |
| GET/POST | /growth/campaigns | growth.read / growth.write | List/create campaigns |
| GET/POST | /growth/spend | growth.read / growth.write | List/ingest source-identified campaign spend |
| GET/POST | /growth/acquisitions | growth.read / growth.write | List/ingest pseudonymous acquisitions and weighted campaign attributions |
| GET/POST | /growth/economics | growth.read / growth.write | List/ingest monthly revenue, variable costs and customer status |
| POST | /growth/metrics/calculate | growth.write | Calculate and persist a cohort metric snapshot |
| GET | /growth/metrics/runs | growth.read | List saved metric snapshots |
| GET | /growth/metrics/runs/:runId | growth.read | Retrieve a saved metric snapshot |

### GrowthPayback semantics

- CAC = campaign spend in the selected acquisition date window divided by campaign-attributed customer equivalents. Multi-campaign attributions contribute fractional equivalents to each selected campaign. If no spend is recorded in the selected currency, CAC is unavailable rather than treated as zero.
- Monthly contribution = subscription revenue less configured variable costs, multiplied by the campaign attribution weight.
- Monthly contribution per active customer uses active matching-currency equivalents as its denominator.
- Recorded retention = active divided by active plus cancelled known matching-currency equivalents. Missing and foreign-currency records are disclosed separately, not silently counted as churn.
- CAC payback months = CAC divided by monthly contribution per active customer, only when contribution is positive.
- Attribution is supplied by the caller; this slice does not collect click/touchpoint history or infer the first/last interaction. `first_touch` and `last_touch` require one campaign at weight 1; `linear` requires equal weights; `manual` accepts positive weights that total exactly 1.
- Recorded retention is a single selected-month status ratio, not a longitudinal retention curve. Exact currency-code matches only; no FX conversion. The spend date window follows the selected acquisition cohort window as an explicit simplifying policy, not causal proof.
- Customer source keys are HMAC-SHA-256 hashed with a tenant namespace before persistence. Set a stable, random `CUSTOMER_KEY_HASH_SECRET` (at least 32 characters). Development/test environments may fall back to `JWT_ACCESS_SECRET`; production refuses to start without the dedicated secret. This is pseudonymisation, not anonymisation or encryption; treat the digest as sensitive and send opaque source keys, never direct PII. Secret rotation requires a planned rehash if stable customer-key matching is later used.
- Each acquisition row represents one acquisition/cohort event. This slice does not deduplicate different source record IDs by customer-key hash; the upstream source must prevent duplicate new-customer events before ingestion if CAC should represent distinct newly acquired customers.
- Spend, acquisition, attribution and monthly-economics source rows reject direct database updates/deletes. There is no in-product correction/supersession workflow in this slice; authorised corrections require a controlled operator migration/rebuild process. Metric runs are immutable and preserve included/excluded source IDs as lineage.

## Scenario Lab

| Method | Route | Permission | Purpose |
|---|---|---|---|
| GET | /scenarios/baselines | scenario.read | List tenant-scoped GrowthPayback and Cost Intelligence metric snapshots for simulation |
| POST | /scenarios/runs | scenario.write | Apply bounded assumptions and persist an immutable scenario run |
| GET | /scenarios/runs | scenario.read | List saved scenario simulations |
| GET | /scenarios/runs/:runId | scenario.read | Retrieve a simulation, assumptions, formula version and source lineage |

### Scenario Lab semantics

- A GrowthPayback metric run is required; a Cost Intelligence metric run is optional.
- Runs are deterministic simulations against immutable baseline snapshots. They do not mutate source records or earlier runs.
- Percentage assumptions are bounded by request validation. Recorded retention changes in percentage points and is clamped to 0–100%.
- CAC, contribution, retention, coverage, cost per completed activity and projected attributable cost use decimal arithmetic.
- Each saved run retains baseline IDs, formula versions, source-lineage objects, assumptions and results. Database triggers reject updates and deletes.
- Growth and cost projections retain their own baseline currencies. No FX conversion is performed.
- Scenario Lab does not infer causality, forecast future outcomes, optimise actions or approve financial decisions.

## Evidence Copilot

| Method | Route | Permission | Purpose |
|---|---|---|---|
| GET | /copilot/capabilities | Authenticated; capabilities filtered by domain read permission | List registered evidence-query templates available to the current role |
| POST | /copilot/ask | Authenticated; underlying domain read permission enforced per intent | Run a fixed, tenant-scoped evidence query and return source references |

### Evidence Copilot semantics

- The request body accepts a single bounded `question` string (4–500 characters). Deterministic keyword routing maps it to one of five registered templates or a workspace overview.
- Supported evidence domains are open invoice reconciliation exceptions (`spend.read`), open operational exceptions (`ops.read`), saved Cost Intelligence metric runs (`cost.read`), saved GrowthPayback metric runs (`growth.read`) and immutable Scenario Lab runs (`scenario.read`).
- The overview executes only registered templates allowed by the current role. Each single-domain query checks its underlying domain permission again on the server.
- SQL is fixed in the service registry and parameterized with the authenticated tenant ID. User text is never interpolated into SQL, treated as SQL, or used as a database filter.
- Queries read existing records; an append-only audit event records selected intent, question length, result count and source domains. The raw question is not written to the audit log.
- Responses include the query method, result summaries, source record identifiers, timestamps and links to their owning MarginOS modules. Source rows are not modified.
- No LLM/provider is connected in this release. It does not generate financial arithmetic, predictions, causal findings or approvals. Ambiguous/unregistered questions are rejected with supported examples.
- Results reflect only data already present in the tenant workspace. No production source connectors, FX conversion or cross-currency aggregation are included.

## Data Imports

| Method | Route | Permission | Purpose |
|---|---|---|---|
| GET | /imports/capabilities | Authenticated; per-template read/write capabilities returned | List supported CSV types, columns and import limits |
| GET | /imports/batches | Authenticated; results restricted to readable domains | List tenant-scoped staged import batches |
| POST | /imports/batches | Domain-specific write permission | Parse, validate and stage CSV rows without changing source ledgers |
| GET | /imports/batches/:batchId | Domain-specific read permission | Retrieve original file metadata, row preview and validation results |
| POST | /imports/batches/:batchId/commit | Domain-specific write permission | Commit every valid row in one tenant transaction |

### Data Imports semantics

- Supported source types are OpsRadar events, Cost Intelligence activities, Cost Intelligence cost records and GrowthPayback campaign spend.
- Uploads are limited to 1.5 MB, 500 data rows, 32 columns and 4,000 characters per cell. The JSON parser allows 2 MB for the CSV string plus its JSON envelope.
- The parser supports UTF-8 BOM, CRLF/LF, quoted commas, escaped double-quotes and multiline quoted fields. Header names must exactly match the selected template.
- Every row is stored with original cell strings, normalized payload when valid, validation errors and CSV row number. Duplicate source identifiers within one file are flagged before staging.
- Batch file SHA-256 is scoped by tenant and source type. Re-uploading identical content returns the existing batch.
- Staging never creates operating records. Commit reuses existing domain services in the same PostgreSQL transaction as batch and audit updates. Any validation/reference/idempotency conflict rolls back all rows.
- Existing domain idempotency handles source-record replay. Committed batches and their rows cannot be updated or deleted; the original preview and target record IDs remain available for traceability.
- Read and write permissions are inherited from the source domain. Batch history is filtered in SQL so inaccessible source types do not affect returned counts or pagination.
- The first release uses direct JSON upload, not object storage or background jobs. Corrected files are staged as new batches; there is no in-place row editing.

## Not yet exposed

Contracts/rates CRUD, CSV import staging, Evidence Copilot, report generation, audit querying and user administration are not yet API-complete. Cost Intelligence, OpsRadar and GrowthPayback each have their initial API slices; production system connectors are not delivered.

## Cost Intelligence

| Method | Route | Permission | Purpose |
|---|---|---|---|
| POST | /costs/activities | cost.write | Ingest a source-identified activity |
| GET | /costs/activities | cost.read | List tenant activities |
| POST | /costs/records | cost.write | Ingest a direct or shared cost record |
| GET | /costs/records | cost.read | List tenant cost records |
| POST | /costs/budgets | cost.write | Create a planned cost baseline |
| GET | /costs/budgets | cost.read | List budget baselines |
| POST | /costs/metrics/calculate | cost.write | Calculate and persist a cost metric snapshot |
| GET | /costs/metrics/runs | cost.read | List saved metric runs |
| GET | /costs/metrics/runs/:runId | cost.read | Retrieve a saved metric snapshot |

### Cost metric semantics

- Cost per completed activity = selected direct cost plus selected shared cost pools divided by activity records with completed status and completion timestamp inside the selected period.
- Failed, cancelled and in-progress activity records do not enter the denominator.
- Direct costs must reference an activity; city/warehouse/vendor dimensions are checked against and inherited from the linked activity when present.
- Shared cost pools must declare the supported allocation basis `completed_activities`.
- Exact currency matches only. Other currencies are counted as excluded; no FX conversion occurs.
- Metric runs store formula version, dimensions and source record IDs in an immutable snapshot.

## SpendGuard shadow-mode source imports (migration 008)

The Data Imports registry includes four linked SpendGuard types in addition to the existing OpsRadar, Cost Intelligence and GrowthPayback types:

- `spend_vendor`: `sourceSystem`, `sourceRecordId`, vendor master data.
- `spend_purchase_order`: references `vendorSourceRecordId`; a JSON `linesJson` cell contains stable `lineId`, description, quantity and unit price.
- `spend_goods_receipt`: references `purchaseOrderSourceRecordId`; its `linesJson` uses the PO's `sourceLineId` with accepted and rejected quantities.
- `spend_invoice`: references the imported vendor and PO source IDs and PO line IDs. Header subtotal, tax and total are checked against invoice line values before staging.

Source system and source record identifiers must remain stable across exports. An identical replay is idempotent; a changed payload returns a conflict rather than overwriting history. Stage and inspect each file; commit batches in dependency order; reconcile invoices as a separate human-triggered step. No invoice decision or payment state is changed.

## SpendGuard reporting and audit

- `GET /reports/spendguard` (`spend.read`) returns tenant-scoped record/reconciliation/review counts, detected exposure grouped by currency and a paginated invoice exception register.
- Optional `from` and `to` ISO dates are used for source counts and reconciliation findings as documented in the response.
- `GET /audit` (`audit.read`) returns a paginated, read-only audit history. Optional filters: `from`, `to` timestamps, `actorId`, `action` and `resourceType`.
