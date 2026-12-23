# M11 Security and Quality Gate

**Status:** First adversarial regression slice CI-verified in run [51329582575](https://github.com/iqz10boat-sketch/MarginOS/actions/runs/51329582575): 49 tests passed, 0 failed, 0 skipped. Migrations 001–007, static checks and the production web build passed.  
**Scope:** Repository-level engineering checks against the current PostgreSQL/Express application. This is not an independent penetration test, compliance assessment or security certification.

## Regression coverage added

| Boundary | Check | Expected result |
|---|---|---|
| PostgreSQL runtime role | Inspect `current_user` in the API connection and its role attributes | Runtime role is not superuser and has no BYPASSRLS |
| Table ownership | Compare tenant table owners with the API runtime role | Runtime role does not own protected tables |
| Forced RLS | Inspect `pg_class.relrowsecurity` and `relforcerowsecurity` for every tenant-owned table from migrations 001–007 | Every protected table has RLS enabled and forced |
| Cross-tenant read | Tenant A transaction queries an explicit Tenant B vendor ID | Zero visible rows |
| Cross-tenant write | Tenant A transaction attempts to insert a row carrying Tenant B's tenant ID | PostgreSQL rejects the write through RLS |
| Pooled connection reuse | Reuse one physical connection across A-scoped, unscoped and B-scoped transactions | A's context is cleared at commit; unscoped sees no rows; B sees only B rows |
| Access-token authorization | Use an existing JWT after changing live membership role/status | Viewer write is denied; disabled membership is unauthenticated; reactivation restores membership |
| CSRF and Origin | Refresh without CSRF and with a foreign Origin | Both requests are rejected |
| Refresh race | Two simultaneous refreshes reuse one refresh token | One rotation succeeds, the competing reuse fails and revokes the complete family |

## Deliberately not claimed

This suite does not establish that every API endpoint is free of IDOR, broken object-level authorization or privilege escalation. Further coverage is still required for every read/write/update/delete/export route and role combination, concurrent review mutations, pooled transactions across all connection-failure paths, object storage, worker jobs, browser E2E, CSP in the deployed reverse proxy, dependency/secret scanning, fuzzing, load and failover tests.

The process-local login rate limiter is not a shared multi-instance control. File imports currently use bounded direct JSON transport; object-storage malware scanning, content-type policy and signed tenant-scoped object keys are not implemented.

## Verification evidence

The exact feature head tested was `d2b5a84d6fe17081539928b7905059e296489005`. The production build also emitted the existing warning that a minified JavaScript chunk exceeds 500 kB; code splitting remains a performance follow-up.

## Merge gate

- All unit and PostgreSQL integration tests pass.
- Migrations apply under the separate migrator login.
- Static API checks and the production web build pass.
- CI evidence is recorded for the exact merged commit.
- Open limitations remain explicitly documented. A green CI run does not mean production readiness.
