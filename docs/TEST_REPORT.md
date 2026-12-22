# Test and Verification Report

## Continuous integration scope

The GitHub Actions workflow is configured to provision PostgreSQL 16, create separate migration and application roles, apply the schema migration through the migrator role, run Node's unit and API integration tests, and build the React application.

## Tests included

### Unit tests
- Decimal half-up rounding.
- Exact decimal line totals and large decimal values.
- Decimal rejection of NaN and Infinity.
- Rate-variance exposure calculation.
- Tenant-owner, finance-reviewer and viewer permission checks.

### PostgreSQL-backed API integration tests
- Tenant/workspace registration through Argon2id identity creation.
- Vendor, PO, GRN and invoice writes against PostgreSQL.
- Tax header/line consistency validation.
- Reconciliation against accepted GRN quantity and PO unit rate.
- Multiple invoice lines referencing the same PO line are aggregated before quantity matching.
- Concurrent same-key reconciliation replay returns one result.
- Duplicate invoice submission conflicts.
- Tenant B cannot list tenant A vendors or read tenant A reconciliation evidence.
- CSRF mismatch is rejected.
- Refresh rotates credentials; reuse of a revoked refresh token revokes the session family.

## Remaining validation

- The integration suite does not yet cover every failure mode in the product brief.
- Add tenant-isolation read/write/delete/export tests for every table and pooled-connection context-reuse tests.
- Add reviewer concurrency and immutable audit mutation tests.
- Add full UI browser tests, CSV import tests, worker retry/dead-letter tests, load tests, dependency audit and secret scanning.
- No performance, production readiness or security certification claims are made.

## Verification discipline

CI results should be checked against the exact commit SHA in the branch. A source test is not the same as an executed test; this report must be updated only from actual workflow results.
