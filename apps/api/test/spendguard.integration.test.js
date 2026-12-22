import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("PostgreSQL-backed SpendGuard workflows preserve tenant isolation and idempotency", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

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

  async function call(path, { method = "GET", body, token, headers = {}, cookies = {} } = {}) {
    const requestHeaders = new Headers(headers);
    if (token) requestHeaders.set("Authorization", "Bearer " + token);
    if (body !== undefined) requestHeaders.set("Content-Type", "application/json");
    const cookieHeader = Object.entries(cookies).map(([name, value]) => name + "=" + value).join("; ");
    if (cookieHeader) requestHeaders.set("Cookie", cookieHeader);
    const response = await fetch(base + path, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    return { status: response.status, payload, cookies: responseCookies(response) };
  }

  async function register(label) {
    const email = "marginos-" + label + "-" + randomUUID() + "@example.test";
    const result = await call("/api/v1/auth/register", {
      method: "POST",
      body: { organisationName: "Integration " + label, email, password: "Test-password-2026-strong" }
    });
    assert.equal(result.status, 201, JSON.stringify(result.payload));
    assert.ok(result.payload.data.accessToken);
    return { token: result.payload.data.accessToken, tenant: result.payload.data.tenant, cookies: result.cookies, email };
  }

  const ownerA = await register("A");
  const ownerB = await register("B");
  let tenantAReconciliationId = null;

  await t.test("creates a complete evidence-backed reconciliation and replays idempotently", async () => {
    const vendorResponse = await call("/api/v1/vendors", {
      method: "POST", token: ownerA.token,
      body: { name: "Integration Logistics", taxId: null, email: "accounts@integration.test", defaultCurrency: "INR" }
    });
    assert.equal(vendorResponse.status, 201, JSON.stringify(vendorResponse.payload));
    const vendorId = vendorResponse.payload.data.id;

    const poResponse = await call("/api/v1/purchase-orders", {
      method: "POST", token: ownerA.token,
      body: {
        vendorId, poNumber: "PO-" + randomUUID().slice(0, 8), orderDate: "2026-12-01", currency: "INR",
        lines: [{ description: "Completed delivery service", quantity: "10.0000", unitPrice: "100.0000" }]
      }
    });
    assert.equal(poResponse.status, 201, JSON.stringify(poResponse.payload));
    const purchaseOrderId = poResponse.payload.data.id;
    const purchaseOrderLineId = poResponse.payload.data.lines[0].id;

    const receiptResponse = await call("/api/v1/goods-received", {
      method: "POST", token: ownerA.token,
      body: {
        purchaseOrderId, receiptNumber: "GRN-" + randomUUID().slice(0, 8),
        lines: [{ purchaseOrderLineId, acceptedQuantity: "5.0000", rejectedQuantity: "0.0000" }]
      }
    });
    assert.equal(receiptResponse.status, 201, JSON.stringify(receiptResponse.payload));

    const invoiceBody = {
      vendorId, purchaseOrderId, invoiceNumber: "INV-" + randomUUID().slice(0, 8),
      invoiceDate: "2026-12-02", currency: "INR", subtotal: "630.00",
      taxTotal: "0.00", additionalCharges: "0.00", totalAmount: "630.00",
      lines: [
        { purchaseOrderLineId, description: "Completed delivery service — part 1", quantity: "3.0000", unitPrice: "105.0000", taxAmount: "0.00" },
        { purchaseOrderLineId, description: "Completed delivery service — part 2", quantity: "3.0000", unitPrice: "105.0000", taxAmount: "0.00" }
      ]
    };
    const badTaxInvoice = await call("/api/v1/invoices", {
      method: "POST", token: ownerA.token,
      body: { ...invoiceBody, invoiceNumber: "INV-TAX-" + randomUUID().slice(0, 8), taxTotal: "1.00", totalAmount: "631.00" }
    });
    assert.equal(badTaxInvoice.status, 400);
    assert.match(badTaxInvoice.payload.error.message, /tax total/i);

    const invoiceResponse = await call("/api/v1/invoices", { method: "POST", token: ownerA.token, body: invoiceBody });
    assert.equal(invoiceResponse.status, 201, JSON.stringify(invoiceResponse.payload));
    const invoiceId = invoiceResponse.payload.data.id;

    const idempotencyKey = "integration-" + randomUUID();
    const [first, replay] = await Promise.all([
      call("/api/v1/invoices/" + invoiceId + "/reconcile", { method: "POST", token: ownerA.token, headers: { "Idempotency-Key": idempotencyKey }, body: {} }),
      call("/api/v1/invoices/" + invoiceId + "/reconcile", { method: "POST", token: ownerA.token, headers: { "Idempotency-Key": idempotencyKey }, body: {} })
    ]);
    assert.equal(first.status, 201, JSON.stringify(first.payload));
    assert.equal(replay.status, 201, JSON.stringify(replay.payload));
    assert.equal(first.payload.data.id, replay.payload.data.id);
    tenantAReconciliationId = first.payload.data.id;
    assert.equal(first.payload.data.status, "needs_review");
    assert.ok(first.payload.data.exceptions.some((item) => item.code === "RATE_MISMATCH"));
    assert.ok(first.payload.data.exceptions.some((item) => item.code === "QUANTITY_EXCEEDS_ACCEPTED"));

    const detail = await call("/api/v1/reconciliations/" + first.payload.data.id, { token: ownerA.token });
    assert.equal(detail.status, 200);
    assert.equal(detail.payload.data.exceptions.length, first.payload.data.exceptionCount);

    const exceptionToResolve = detail.payload.data.exceptions.find((item) => item.review_status === "open");
    assert.ok(exceptionToResolve);
    const resolution = await call("/api/v1/reconciliation-exceptions/" + exceptionToResolve.id + "/resolve", {
      method: "POST", token: ownerA.token,
      body: { resolution: "resolved", resolutionNote: "Compared the invoice line with the accepted receipt and recorded the verified disposition." }
    });
    assert.equal(resolution.status, 200, JSON.stringify(resolution.payload));
    assert.equal(resolution.payload.data.review_status, "resolved");
    const updatedDetail = await call("/api/v1/reconciliations/" + first.payload.data.id, { token: ownerA.token });
    assert.equal(updatedDetail.payload.data.exceptions.find((item) => item.id === exceptionToResolve.id).review_status, "resolved");

    const duplicateInvoice = await call("/api/v1/invoices", { method: "POST", token: ownerA.token, body: invoiceBody });
    assert.equal(duplicateInvoice.status, 409);
  });

  await t.test("does not expose tenant A records to tenant B", async () => {
    const listA = await call("/api/v1/vendors", { token: ownerA.token });
    const listB = await call("/api/v1/vendors", { token: ownerB.token });
    assert.equal(listA.status, 200);
    assert.ok(listA.payload.data.total >= 1);
    assert.equal(listB.status, 200);
    assert.equal(listB.payload.data.total, 0);
    assert.ok(tenantAReconciliationId);
    const foreignReconciliation = await call("/api/v1/reconciliations/" + tenantAReconciliationId, { token: ownerB.token });
    assert.equal(foreignReconciliation.status, 404);
  });

  await t.test("rotates refresh cookies and revokes a family on token reuse", async () => {
    const origin = process.env.WEB_ORIGIN || "http://localhost:5173";
    const oldCookies = ownerA.cookies;
    assert.ok(oldCookies.marginos_refresh);
    assert.ok(oldCookies.marginos_csrf);

    const invalidCsrf = await call("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Origin: origin, "X-CSRF-Token": "not-the-csrf-token" },
      cookies: oldCookies
    });
    assert.equal(invalidCsrf.status, 403);

    const rotated = await call("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Origin: origin, "X-CSRF-Token": oldCookies.marginos_csrf },
      cookies: oldCookies
    });
    assert.equal(rotated.status, 200, JSON.stringify(rotated.payload));
    assert.ok(rotated.cookies.marginos_refresh);
    assert.notEqual(rotated.cookies.marginos_refresh, oldCookies.marginos_refresh);

    const reused = await call("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Origin: origin, "X-CSRF-Token": oldCookies.marginos_csrf },
      cookies: oldCookies
    });
    assert.equal(reused.status, 401);

    const newCookies = { ...rotated.cookies, marginos_csrf: rotated.cookies.marginos_csrf };
    const revokedFamily = await call("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Origin: origin, "X-CSRF-Token": newCookies.marginos_csrf },
      cookies: newCookies
    });
    assert.equal(revokedFamily.status, 401);
  });
});
