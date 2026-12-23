# Database Design

## Platform and identity

- tenants holds organisation status/settings.
- users is a global identity record; email is unique.
- memberships maps a user to a tenant and a constrained role. RLS allows tenant-scoped access, plus a user to read their own memberships during tenant discovery at login.
- sessions stores refresh token hashes, CSRF hashes, family IDs, expiry, revocation and replacement metadata. It is global auth metadata so refresh lookup can happen before tenant context is known.

## SpendGuard

- vendors belongs to a tenant; vendor tax IDs are unique within a tenant where supplied.
- vendor_contracts and contract_rates persist immutable contract terms and effective-dated rate cards. A status trigger permits draft→active→expired/terminated only; active contracts require at least one rate. Rate insertion serializes per contract/rate code and prevents effective-date overlap; rate rows are append-only.
- purchase_orders belongs to a vendor and can reference a same-vendor contract. purchase_order_lines use exact quantity/rate values and optionally snapshot contract rate ID, rate code, unit and unit rate; a database trigger validates the snapshot against the selected contract rate and PO date.
- goods_receipts can have multiple rows per PO; receipt lines preserve accepted and rejected quantities and reference the same PO line/PO pair.
- invoices references a PO and the same vendor; a unique tenant/vendor/normalised-number index prevents duplicate invoice submissions.
- invoice_lines references PO lines through a tenant/PO-aware composite foreign key.
- reconciliation_runs stores the immutable run outcome; reconciliation_exceptions stores expected/actual/difference values and JSON evidence, plus reviewer resolution history.

## Governance and reliability

- audit_events is append-only by trigger.
- idempotency_keys scopes a key by tenant, actor and operation, stores a request hash and completed JSON response.
- All tenant-owned tables use RLS and FORCE ROW LEVEL SECURITY. The API tenant transaction helper uses set_config with transaction-local settings so context cannot leak when a pooled connection is returned.

## Money and precision

Financial amounts use NUMERIC(18,2) and rates/quantities use NUMERIC(18,4). The API passes decimal strings and uses decimal.js for calculations. The initial rounding policy is ROUND_HALF_UP at the presentation/storage boundary; formulas and denominator policies must be expanded per metric as additional modules are delivered.

## Contract and PO rate provenance

- Migration 010 links purchase orders to an optional same-vendor vendor contract and lines to optional contract rate rows.
- Contract-backed lines preserve the agreed unit rate, rate code and unit at PO creation so invoice reconciliation remains reproducible against the PO-time commercial terms.
- Contract rates are append-only; replacements use a new non-overlapping effective-dated row while the contract remains in draft. Contract terms themselves cannot be edited after creation.

## Cost Intelligence

- `cost_activities` stores source-identified operating activity outcomes, timestamps and operating dimensions; tenant/vendor references are composite.
- `cost_records` stores source-identified direct or shared cost entries. Direct cost rows reference an activity; shared pools require the declared completed-activity allocation basis.
- `cost_budgets` stores planned cost baselines by city, activity, period and currency. Partial unique indexes handle city-specific and all-city baselines.
- `cost_metric_runs` stores formula-versioned results and included/excluded source lineage. Metric runs are immutable by database trigger.
- All Cost Intelligence tables use ENABLE/FORCE ROW LEVEL SECURITY with transaction-local tenant scope.

## GrowthPayback

- `marketing_channels` and `marketing_campaigns` hold tenant-scoped channel and campaign identities.
- `marketing_spend` stores source-identified spend with payload-hash idempotency.
- `customer_acquisitions` stores hashed pseudonymous customer keys; `acquisition_attributions` stores campaign weights constrained to total exactly one.
- `customer_monthly_economics` stores month-level subscription revenue, variable costs, currency and active/cancelled status, unique per acquisition/month.
- `marketing_spend`, `customer_acquisitions`, `acquisition_attributions` and `customer_monthly_economics` are append-only at the database trigger layer. No in-product correction/supersession workflow exists yet; authorised corrections require a controlled operator migration/rebuild.
- `growth_metric_runs` stores immutable formula-versioned CAC, contribution, recorded retention, coverage and payback snapshots with source lineage.
- Every GrowthPayback table uses ENABLE/FORCE ROW LEVEL SECURITY.


## Scenario Lab and Audit Log

- `scenario_runs` stores an immutable what-if result with name, tenant-owned GrowthPayback baseline, optional Cost Intelligence baseline, formula version, assumptions, results and inherited source lineage. RLS is enabled and forced; a database trigger rejects updates and deletes.
- Audit Log reads the existing append-only `audit_events` table through a tenant-scoped, paginated query. The API exposes no mutation route.


## Data Imports

- `import_batches` stores tenant, dataset identifier, filename, SHA-256 checksum, validation/commit status, row counts and actor/timestamps.
- `import_batch_rows` stores each staged raw row, normalized row, validation errors and destination resource id after commit.
- Both tables use RLS with FORCE ROW LEVEL SECURITY. Exact file+dataset checksum is unique per tenant.
- A committed batch and its rows are immutable by database triggers. The original file blob is not stored, but staged row payloads remain available for review and traceability.

## Reports

- `report_runs` stores tenant-scoped report type, name, parameters, generated results, source lineage, formula version and creator/time.
- RLS is enabled and forced. A database trigger rejects updates/deletes so a saved report remains a reproducible point-in-time snapshot.


## Credit Notes

- `credit_notes` reference the original invoice, vendor and purchase order; invoice-scoped normalized credit numbers are unique.
- `credit_note_lines` reference original invoice lines and PO lines, retaining credited quantity, source unit rate and tax amount.
- Draft notes reserve uncredited quantity for subsequent drafts but do not change invoice reconciliation. Posting rechecks posted-credit quantity while holding the original invoice row lock.
- Credit-note headers allow only draft→posted/void transitions and forbid content changes after draft creation. Lines cannot be inserted into void/posted notes, cannot be re-parented, and are immutable once posted. Posted credits reduce previously billed quantities when future invoice reconciliations calculate remaining accepted receipt quantity. Migrations 011 and 012 provide the ledger and hardening triggers.
- All credit-note tables use RLS with FORCE ROW LEVEL SECURITY.
