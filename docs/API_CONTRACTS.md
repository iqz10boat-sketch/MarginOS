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
| POST | /scenarios/runs | scenario.write | Calculate and save a deterministic scenario snapshot |
| GET | /scenarios/runs | scenario.read | List saved scenarios |
| GET | /scenarios/runs/:runId | scenario.read | Retrieve saved assumptions, outputs and source lineage |

### Scenario Lab semantics

- A scenario must reference a tenant-owned GrowthPayback metric run; it may also reference a tenant-owned Cost Intelligence metric run.
- Growth assumptions adjust attributed spend, acquisition equivalents, contribution per active customer and recorded retention percentage points.
- Optional cost assumptions adjust completed activity volume and cost per completed activity.
- Calculations use decimal.js and fixed formula version `marginos-scenario-v1`. Missing baselines remain unavailable; retention is clamped between zero and one hundred percent.
- The scenario output stores its assumptions, formula version, baseline run IDs and inherited source lineage. Scenario snapshots are immutable.
- These are deterministic sensitivity calculations, not forecasts, causal estimates or guaranteed savings. The source metric's attribution, currency and coverage limitations carry forward.

## Audit Log

| Method | Route | Permission | Purpose |
|---|---|---|---|
| GET | /audit/events | audit.read | List and filter tenant-scoped audit events |

Supported exact filters: `action`, `resourceType`, `outcome`, `actorId`, `from` and `to`. Results are paginated and sorted newest first. There are no audit mutation routes.

## Not yet exposed

Contracts/rates CRUD, CSV import staging, Scenario Lab, Evidence Copilot, report generation, audit querying and user administration are not yet API-complete. Cost Intelligence, OpsRadar and GrowthPayback each have their initial API slices; production system connectors are not delivered.

## Cost Intelligence

| Method | Route | Permission | Purpose |
|---|---|---|---|
| POST | /costs/activities | cost.write | Ingest a source-identified activity |
| GET | /costs/activities | cost.read | List tenant activities |
| POST | /costs/records | cost.write | Ingest a direct or shared cost record |
| GET | /costs/records | cost.read | List tenant cost records |
| POST | /costs/budgets | cost.write | Create a planned cost baseline |
| GET | /costs/budgets | cost.read | List budget baselines |
| POST | /costs/metrics/calculate | cost.read | Calculate and persist a cost metric snapshot |
| GET | /costs/metrics/runs | cost.read | List saved metric runs |
| GET | /costs/metrics/runs/:runId | cost.read | Retrieve a saved metric snapshot |

### Cost metric semantics

- Cost per completed activity = selected direct cost plus selected shared cost pools divided by activity records with completed status and completion timestamp inside the selected period.
- Failed, cancelled and in-progress activity records do not enter the denominator.
- Direct costs must reference an activity; city/warehouse/vendor dimensions are checked against and inherited from the linked activity when present.
- Shared cost pools must declare the supported allocation basis `completed_activities`.
- Exact currency matches only. Other currencies are counted as excluded; no FX conversion occurs.
- Metric runs store formula version, dimensions and source record IDs in an immutable snapshot.