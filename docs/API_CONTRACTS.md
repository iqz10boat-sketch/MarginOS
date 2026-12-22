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

## Not yet exposed

Contracts/rates CRUD, imports, cost, operations events, growth/cohorts, scenarios, reports, audit querying, Copilot tools and user administration are not yet API-complete.
