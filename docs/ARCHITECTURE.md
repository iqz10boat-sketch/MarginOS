# Architecture

## Deployment shape

MarginOS starts as a modular monolith with three Node.js runtime concerns:

- apps/web: React + Vite desktop-first web client.
- apps/api: Express REST API and domain orchestration.
- apps/worker: separate BullMQ worker process for asynchronous jobs.

Shared infrastructure is PostgreSQL for transactional records, Redis for queues, and MinIO/S3-compatible object storage reserved for private attachments. The current business workflow does not yet use MinIO and the worker does not yet process domain jobs.

## Request flow

1. The browser sends a short-lived bearer access token held in memory.
2. The API validates JWT signature, issuer, audience and expiration.
3. The API checks the referenced session and current tenant membership/role.
4. A tenant-aware transaction sets app.tenant_id and app.user_id with transaction-local set_config.
5. PostgreSQL RLS policies provide a second tenant boundary.
6. Domain writes and audit events commit in the same transaction.
7. Reconciliation also commits its idempotency response in the same transaction as the result and exceptions.

## SpendGuard domain flow

Vendor → Purchase Order → Goods Receipt(s) → Invoice → Reconciliation Run → Exception Review

A purchase order may have multiple receipts. An invoice line references the PO line; reconciliation compares the invoiced rate with the PO rate and invoiced quantity with accepted receipt quantity after subtracting quantities billed by other non-void invoices. A duplicate vendor invoice number is blocked by a tenant-scoped unique index.

## Data boundaries

- Money is stored using PostgreSQL NUMERIC; JavaScript calculations use decimal.js.
- Tenant-owned records carry tenant_id and RLS policies are forced for the application role.
- User credentials and authentication sessions are separated from tenant business records.
- Audit events are append-only through a database trigger.
- Original records are not overwritten by a reconciliation run; results are stored separately with evidence.

## API conventions

Versioned REST routes are under /api/v1. Success responses use { data, requestId }; errors use { error: { code, message, details? }, requestId }. Pagination uses page and limit, capped at 100.

## Deliberate exclusions in this increment

No microservices, event bus, arbitrary SQL assistant, automatic invoice decisions, production secrets, customer-specific connector, or real Rentomojo data are included. Domain event outbox/inbox and imports remain future work.

## Evidence Copilot query boundary

Evidence Copilot uses a fixed registry of tenant-scoped, parameterized read queries. Deterministic intent routing selects only a registered query; natural-language text is never interpolated into SQL and ambiguous requests are rejected. The server checks the current role's underlying domain read permission for each query. A workspace overview executes only the registered reads available to that role. Source rows remain unchanged; an append-only audit event stores the selected query intent and counts, not the raw question. An LLM adapter is deliberately not connected in this increment.


## Data Imports transaction boundary

Imports use two phases. Phase one parses and validates bounded CSV content and stores original cell values plus normalized rows in tenant-scoped staging tables; it does not write source-domain records. Phase two locks the batch and commits all rows through existing OpsRadar, Cost Intelligence or GrowthPayback services using the same transaction-local tenant context. Source idempotency and domain validation remain authoritative. A failure rolls back source writes and batch state. Only committed batches become immutable. Import permissions are inherited per source domain, and batch history is filtered in SQL by the domains the caller can read.


## Executive Overview read model

Executive Overview is a read-only tenant transaction over existing domain tables. The API checks the current membership role independently for SpendGuard, OpsRadar, Cost Intelligence, GrowthPayback, Scenario Lab and each Data Imports source type before running a query. It reads counts and latest saved snapshots; it does not create a second analytics store or perform new financial calculations. Exposure is grouped by currency; saved cost/growth snapshots retain their own period, formula version and currency. No snapshot values are combined across unlike periods or currencies.
