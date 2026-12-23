import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

const protectedTables = [
  "memberships","audit_events","idempotency_keys","vendors","vendor_contracts","contract_rates",
  "purchase_orders","purchase_order_lines","goods_receipts","goods_receipt_lines","invoices",
  "invoice_lines","reconciliation_runs","reconciliation_exceptions",
  "operational_events","operational_exceptions",
  "cost_activities","cost_records","cost_budgets","cost_metric_runs",
  "marketing_channels","marketing_campaigns","marketing_spend","customer_acquisitions",
  "acquisition_attributions","customer_monthly_economics","growth_metric_runs",
  "scenario_runs","import_batches","import_batch_rows","spend_source_records"
];

function responseCookies(response) {
  const headers = response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie")].filter(Boolean);
  const values = {};
  for (const header of headers) {
    const first = header.split(";", 1)[0];
    const separator = first.indexOf("=");
    if (separator > 0) values[first.slice(0, separator)] = first.slice(separator + 1);
  }
  return values;
}

test("runtime database role, forced RLS and pooled tenant context are enforced", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async t => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
  });

  async function call(path, { method = "GET", body, token } = {}) {
    const headers = new Headers();
    if (token) headers.set("Authorization", "Bearer " + token);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  async function register(label) {
    const response = await call("/api/v1/auth/register", {
      method: "POST",
      body: {
        organisationName: "Security Boundary " + label,
        email: "security-" + label + "-" + randomUUID() + "@example.test",
        password: "Test-password-2026-strong"
      }
    });
    assert.equal(response.status, 201, JSON.stringify(response.payload));
    return response.payload.data;
  }

  const tenantA = await register("A");
  const tenantB = await register("B");
  const vendorA = await call("/api/v1/vendors", {
    method: "POST", token: tenantA.accessToken,
    body: { name: "Tenant A supplier", defaultCurrency: "INR" }
  });
  const vendorB = await call("/api/v1/vendors", {
    method: "POST", token: tenantB.accessToken,
    body: { name: "Tenant B supplier", defaultCurrency: "INR" }
  });
  assert.equal(vendorA.status, 201, JSON.stringify(vendorA.payload));
  assert.equal(vendorB.status, 201, JSON.stringify(vendorB.payload));

  const role = await pool.query(
    `SELECT current_user AS role_name,r.rolsuper,r.rolbypassrls
       FROM pg_roles r WHERE r.rolname=current_user`
  );
  assert.equal(role.rowCount, 1);
  assert.equal(role.rows[0].rolsuper, false, "API runtime must not be a PostgreSQL superuser");
  assert.equal(role.rows[0].rolbypassrls, false, "API runtime must not have BYPASSRLS");

  const tableState = await pool.query(
    `SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
            pg_get_userbyid(c.relowner) AS owner_name
       FROM pg_class c
       JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1::text[])`,
    [protectedTables]
  );
  const byName = new Map(tableState.rows.map(row => [row.relname, row]));
  const missing = protectedTables.filter(name => !byName.has(name));
  assert.deepEqual(missing, [], "Every tenant-owned table must exist in the audited schema");
  for (const name of protectedTables) {
    const table = byName.get(name);
    assert.equal(table.relrowsecurity, true, name + " must enable RLS");
    assert.equal(table.relforcerowsecurity, true, name + " must FORCE RLS");
    assert.notEqual(table.owner_name, role.rows[0].role_name, name + " must not be owned by the runtime API role");
  }

  const hiddenVendor = await withTenant(tenantA.tenant.id, client => client.query(
    "SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2",
    [tenantB.tenant.id, vendorB.payload.data.id]
  ), tenantA.user.id);
  assert.equal(hiddenVendor.rowCount, 0, "A tenant-scoped transaction must not read another tenant's row");

  await assert.rejects(withTenant(tenantA.tenant.id, client => client.query(
    `INSERT INTO vendors(tenant_id,name,default_currency,created_by)
     VALUES($1,'Cross-tenant injection','INR',$2)`,
    [tenantB.tenant.id, tenantA.user.id]
  ), tenantA.user.id), /row-level security/i);

  // Reuse one physical pooled connection across three transactions. The transaction-local
  // tenant/user settings must be cleared at COMMIT and must never bleed into the next borrower.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)",
      [tenantA.tenant.id, tenantA.user.id]
    );
    const insideA = await client.query("SELECT count(*)::int AS total FROM vendors");
    assert.equal(insideA.rows[0].total, 1);
    await client.query("COMMIT");

    await client.query("BEGIN");
    const unscoped = await client.query(
      `SELECT count(*)::int AS total,
              current_setting('app.tenant_id',true) AS tenant_context,
              current_setting('app.user_id',true) AS user_context
         FROM vendors`
    );
    assert.equal(unscoped.rows[0].total, 0, "An unscoped pooled transaction must see no tenant rows");
    assert.ok(!unscoped.rows[0].tenant_context, "Tenant GUC must be cleared after commit");
    assert.ok(!unscoped.rows[0].user_context, "User GUC must be cleared after commit");
    await client.query("COMMIT");

    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantB.tenant.id]);
    const insideB = await client.query("SELECT id FROM vendors");
    assert.equal(insideB.rowCount, 1);
    assert.equal(insideB.rows[0].id, vendorB.payload.data.id);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});

test("API authorization rechecks live membership and refresh sessions enforce CSRF, Origin and reuse controls", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async t => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  });

  async function call(path, { method = "GET", body, token, headers = {}, cookies = {} } = {}) {
    const requestHeaders = new Headers(headers);
    if (token) requestHeaders.set("Authorization", "Bearer " + token);
    if (body !== undefined) requestHeaders.set("Content-Type", "application/json");
    const cookieHeader = Object.entries(cookies).map(([name, value]) => name + "=" + value).join("; ");
    if (cookieHeader) requestHeaders.set("Cookie", cookieHeader);
    const response = await fetch(base + path, {
      method, headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return {
      status: response.status,
      payload: await response.json().catch(() => ({})),
      cookies: responseCookies(response)
    };
  }

  async function register(label) {
    const response = await call("/api/v1/auth/register", {
      method: "POST",
      body: {
        organisationName: "Membership Security " + label,
        email: "membership-" + label + "-" + randomUUID() + "@example.test",
        password: "Test-password-2026-strong"
      }
    });
    assert.equal(response.status, 201, JSON.stringify(response.payload));
    return {
      ...response.payload.data,
      cookies: response.cookies
    };
  }

  const owner = await register("owner");
  const unauthenticated = await call("/api/v1/vendors");
  const malformedToken = await call("/api/v1/vendors", { token: "not-a-valid-jwt" });
  assert.equal(unauthenticated.status, 401);
  assert.equal(malformedToken.status, 401);

  const created = await call("/api/v1/vendors", {
    method: "POST", token: owner.accessToken,
    body: { name: "Current Membership Supplier", defaultCurrency: "INR" }
  });
  assert.equal(created.status, 201, JSON.stringify(created.payload));

  await withTenant(owner.tenant.id, client => client.query(
    "UPDATE memberships SET role='viewer' WHERE tenant_id=$1 AND user_id=$2",
    [owner.tenant.id, owner.user.id]
  ), owner.user.id);
  const readAsViewer = await call("/api/v1/vendors", { token: owner.accessToken });
  const writeAsViewer = await call("/api/v1/vendors", {
    method: "POST", token: owner.accessToken,
    body: { name: "Viewer must not create this", defaultCurrency: "INR" }
  });
  assert.equal(readAsViewer.status, 200, JSON.stringify(readAsViewer.payload));
  assert.equal(writeAsViewer.status, 403, "A still-valid JWT must not preserve a revoked write role");

  await withTenant(owner.tenant.id, client => client.query(
    "UPDATE memberships SET status='disabled' WHERE tenant_id=$1 AND user_id=$2",
    [owner.tenant.id, owner.user.id]
  ), owner.user.id);
  const disabledMembership = await call("/api/v1/vendors", { token: owner.accessToken });
  assert.equal(disabledMembership.status, 401, "A disabled membership must invalidate access on the next request");

  await withTenant(owner.tenant.id, client => client.query(
    "UPDATE memberships SET status='active',role='tenant_owner' WHERE tenant_id=$1 AND user_id=$2",
    [owner.tenant.id, owner.user.id]
  ), owner.user.id);
  const reactivated = await call("/api/v1/vendors", { token: owner.accessToken });
  assert.equal(reactivated.status, 200, "Reactivation should restore membership access without issuing a new JWT");

  const origin = process.env.WEB_ORIGIN || "http://localhost:5173";
  const cookies = owner.cookies;
  assert.ok(cookies.marginos_refresh);
  assert.ok(cookies.marginos_csrf);
  const missingCsrf = await call("/api/v1/auth/refresh", {
    method: "POST", headers: { Origin: origin }, cookies
  });
  assert.equal(missingCsrf.status, 403);
  const wrongOrigin = await call("/api/v1/auth/refresh", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "X-CSRF-Token": cookies.marginos_csrf },
    cookies
  });
  assert.equal(wrongOrigin.status, 403);
  const rotated = await call("/api/v1/auth/refresh", {
    method: "POST",
    headers: { Origin: origin, "X-CSRF-Token": cookies.marginos_csrf },
    cookies
  });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.payload));
  assert.notEqual(rotated.cookies.marginos_refresh, cookies.marginos_refresh);

  const concurrent = await register("concurrent-refresh");
  const concurrentCookies = concurrent.cookies;
  const headers = { Origin: origin, "X-CSRF-Token": concurrentCookies.marginos_csrf };
  const raced = await Promise.all([
    call("/api/v1/auth/refresh", { method: "POST", headers, cookies: concurrentCookies }),
    call("/api/v1/auth/refresh", { method: "POST", headers, cookies: concurrentCookies })
  ]);
  assert.deepEqual(raced.map(item => item.status).sort(), [200, 401]);
  const winningCookies = raced.find(item => item.status === 200).cookies;
  const familyAfterReuse = await call("/api/v1/auth/refresh", {
    method: "POST",
    headers: { Origin: origin, "X-CSRF-Token": winningCookies.marginos_csrf },
    cookies: winningCookies
  });
  assert.equal(familyAfterReuse.status, 401, "Concurrent reuse must revoke the entire refresh-token family");
});
