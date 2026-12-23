# MarginOS

**Growth, Operations & Financial Decision Intelligence Platform**

MarginOS is an intelligence layer for operations-intensive businesses. It is designed to connect vendor spend, operating activity, customer outcomes and financial contribution without replacing a company's ERP, CRM, fleet or logistics systems.

> Current delivery status: foundation/SpendGuard, OpsRadar, Cost Intelligence and the first GrowthPayback API/UI vertical slice are CI-verified. GrowthPayback run 51270554977 passed 29 tests with both migrations 004 and 005 applied.

## Implemented in this branch

- JavaScript ES modules, Node.js 22, Express API and React/Vite frontend.
- PostgreSQL schema with tenant-aware constraints, Row-Level Security and an initial migration.
- Separate PostgreSQL migration and application logins; the runtime API role is configured as a non-superuser and NOBYPASSRLS.
- Argon2id password hashing, short-lived access JWTs, hashed refresh tokens, rotation, reuse-family revocation and HttpOnly refresh cookies.
- Server-side role permissions and transaction-local tenant context.
- Append-only audit events for implemented identity and SpendGuard actions.
- Vendor, effective-dated contract/rate-card, purchase order, goods receipt, invoice and credit note workflows.
- Optional contract-backed purchase orders that snapshot selected effective rates and surface contract-rate mismatches during reconciliation.
- Draft and posted invoice credits with original-line quantity controls, immutable posted history and future billed-quantity adjustment.
- Decimal-safe invoice header/line validation and idempotent reconciliation with rate, accepted-quantity, over-receipt, currency and header-total checks.
- Evidence-linked exceptions and human exception resolution. Reconciliation never approves, rejects or pays an invoice.
- OpsRadar normalized event ingestion, correlation, deterministic exception rules, evidence and human review.
- Cost Intelligence activity/cost/budget workflows and saved decimal-safe cost-per-completed-activity snapshots with source lineage.
- GrowthPayback channel/campaign, spend, pseudonymous acquisition, weighted attribution and monthly customer economics workflows, with CAC, contribution, recorded retention, coverage and payback snapshots.
- Scenario Lab deterministic sensitivity analysis against immutable growth and optional cost snapshots, with saved assumptions/results and baseline lineage.
- Read-only tenant-scoped Audit Log filters over the append-only event ledger.
- React workspace shell and SpendGuard record views with vendor, PO, GRN and invoice creation, reconciliation and human exception review.
- Docker Compose for PostgreSQL, Redis, MinIO, API, worker and web development services.
- Unit tests plus PostgreSQL-backed SpendGuard and OpsRadar integration suites; CI provisions PostgreSQL, applies numbered migrations and runs the API tests.

## Requirements

Docker Engine/Desktop with Compose v2, or Node.js 22 and PostgreSQL 16. Copy .env.example to .env and replace the development credentials and JWT secret before starting.

## Run locally with Docker

1. Copy .env.example to .env.
2. Set JWT_ACCESS_SECRET, CUSTOMER_KEY_HASH_SECRET, POSTGRES_ADMIN_PASSWORD, MARGINOS_APP_PASSWORD and MARGINOS_MIGRATOR_PASSWORD to unique local values.
3. Run: docker compose up --build
4. Open http://localhost:5173. API health is available at http://localhost:4000/health/live and /health/ready.

The API container applies migrations using the separate migrator login before starting. The API connects as marginos_app, configured as NOSUPERUSER and NOBYPASSRLS. The Postgres bootstrap script creates the two logins on a fresh database volume. If an earlier local volume exists from a different schema bootstrap, review it before reinitialising; docker compose down -v deletes local database data.

In the initial local environment, ALLOW_SIGNUP=true permits the first workspace owner to register. Turn it off after workspace creation or before any shared deployment.

## Seed a local SpendGuard demo

Create a local workspace owner while self-registration is enabled. Set `MARGINOS_DEMO_EMAIL` and `MARGINOS_DEMO_PASSWORD` (at least 12 characters), then run `npm run demo:seed`. The seeder creates only synthetic SpendGuard vendor, PO, partial GRN, invoice and reconciliation records. It does not seed OpsRadar, Cost Intelligence or the other planned modules. Use a dedicated local demo workspace; these records are not Rentomojo data or actual business outcomes. See `docs/DEMO_WALKTHROUGH.md`.

## Run services directly

1. Copy .env.example to .env and set secure local credentials.
2. Run docker compose up -d postgres redis minio.
3. Run npm install, then npm run migrate, then npm run dev.

Vite proxies /api to http://localhost:4000 by default. WEB_ORIGIN must match the browser origin exactly.

## SpendGuard workflow

1. Register a workspace owner from the login screen.
2. Add a vendor in SpendGuard.
3. Create purchase orders, goods receipts and invoices through the documented API.
4. Reconcile an invoice using an Idempotency-Key header.
5. Inspect exception evidence and resolve exceptions using a reviewer-authorised request.

API requests use JSON. Authenticated requests send an Authorization: Bearer access token header. Refresh tokens are never returned to JavaScript; they are stored in an HttpOnly cookie. Refresh/logout operations require the CSRF cookie value in X-CSRF-Token.

## Key commands

- npm run migrate
- npm test
- npm run check
- npm run build

Set RUN_DB_INTEGRATION_TESTS=true to run the PostgreSQL-backed integration tests outside CI. Apply migrations first. Integration tests are skipped by default when no database is available.

## Data and customer claims

No Rentomojo private data is included or accessed. No synthetic dataset or integration with Rentomojo has been delivered in this milestone. Do not present MarginOS output as Rentomojo performance, confirmed savings, fraud detection or a validated customer outcome without authorised source data and a measured baseline.

## Current limitations

- SpendGuard is the first verified vertical slice. OpsRadar is CI-verified. Cost Intelligence has a complete first API/UI/data slice and is CI-verified. GrowthPayback's first API/UI vertical slice is CI-verified (29 tests, no failures or skips); Scenario Lab, Audit Log, Data Imports and Reports now have initial API/UI workflows on the stacked development branch, with the combined verification run pending. Data Imports supports four fixed-header CSV datasets and an atomic commit path. Reports save immutable multi-domain snapshots. Their current boundaries are recorded in `docs/KNOWN_LIMITATIONS.md`. GrowthPayback's explicit limitations remain: supplied attribution weights rather than touchpoint inference, source-level acquisition deduplication required upstream, exact-currency calculations without FX, and no production marketing/CRM connectors. Evidence Copilot model integration, user administration and report file exports remain unimplemented.
- Contract/rate amendments and credit notes remain incomplete; current contract terms and rate rows are immutable, and contract rates are selected at PO creation.
- CSV import staging, object-storage integration, password reset, account invitations, MFA and a production email provider are not implemented.
- The background worker starts and processes a health/ping job only; business jobs are not wired yet.
- The CI integration suite covers key core paths, but complete browser E2E, broader concurrency/failure-path coverage, dependency and performance testing remain outstanding. See docs/TEST_REPORT.md.

See docs/IMPLEMENTATION_PLAN.md for the delivery sequence and docs/DEVELOPMENT_LOG.md for changes made to date.


## Implementation status and limitations

See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) for the implemented slices, explicit boundaries and remaining production-readiness work. The branch is an engineering build; do not use real company financial or customer data until the security, data-governance and operational gates have been completed.
