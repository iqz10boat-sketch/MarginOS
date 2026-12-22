# Security Threat Model

## Scope and classification

MarginOS may contain commercially sensitive vendor, contract, invoice, operational and customer-economics data. Assume all tenant-supplied fields, uploaded files, imported rows and external model content are untrusted.

## Assets

- User passwords and active refresh sessions.
- Tenant boundaries, roles and business records.
- Invoice/PO/GRN values and reconciliation evidence.
- Audit events and import lineage.
- Environment secrets, database credentials and object-storage credentials.

## Trust boundaries

- Browser ↔ API over HTTPS in a deployed environment.
- API ↔ PostgreSQL through pooled connections.
- API ↔ Redis worker queue.
- Future file-import boundary ↔ private object storage.
- Future optional analytics-provider boundary.

## Implemented controls in the current source

- Argon2id password hashing; passwords are never returned by APIs.
- Short-lived HS256 access JWTs, configured secret minimum length, issuer and audience validation.
- Opaque refresh tokens stored only as SHA-256 hashes; refresh rotation, family reuse detection and revocation.
- HttpOnly, SameSite=Strict refresh cookie and a double-submit CSRF token for refresh/logout; exact Origin check on those routes.
- Login rate limiting, request schema validation, JSON body limit, Helmet headers and CORS allowlisting.
- Server-side role checks and current membership lookup on authenticated requests.
- Transaction-local tenant context, forced PostgreSQL RLS and tenant-aware foreign keys.
- Separate PostgreSQL migration and application logins. The application role is created NOSUPERUSER and NOBYPASSRLS; the migrator owns tables and applies migrations separately.
- Idempotency key unique constraint for the reconciliation command; request hash mismatch returns conflict.
- Audit insert shares the business transaction; audit UPDATE/DELETE rejected by trigger.
- Parameterised SQL and generic production error responses.

## High-priority remaining controls

- Verify database roles and grants on every deployment. Do not run the API with a superuser, table owner or BYPASSRLS role. Keep migration credentials out of the API runtime in production.
- Add password reset, invitation/role-management, MFA or enterprise SSO flows only with secure token and notification designs.
- Add integration tests for cross-tenant read/write/delete/export attempts and pooled-connection context leakage.
- Add refresh-token concurrency/reuse tests, CSRF tests, permission matrix tests and session revocation tests.
- Add security headers/CSP review against the built frontend, dependency/secret scanning and a production proxy/TLS deployment guide.
- Add file scanning, content-type allowlists, size limits, signed URLs and tenant-scoped object keys before imports or attachments ship.
- Add login throttling across instances using a shared store before public deployment; current limiter uses process memory.

## Important caveats

This is a threat-model baseline, not a security certification. No security audit has been run. Do not claim the system is vulnerability-free or production-hardened. The current signup route is intended only for a controlled local demonstration; set ALLOW_SIGNUP=false outside that context.
