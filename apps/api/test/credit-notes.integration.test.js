import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Credit notes reserve draft quantities and reduce billed quantity only after posting", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await pool.end(); });
  async function call(path, { method = "GET", body, token, headers = {} } = {}) {
    const requestHeaders = new Headers(headers);
    if (token) requestHeaders.set("Authorization", "Bearer " + token);
    if (body !== undefined) requestHeaders.set("Content-Type", "application/json");
    const response = await fetch(base + path, { method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  const registration = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Credit Note Test", email: "credit-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(registration.status, 201, JSON.stringify(registration.payload));
  const owner = registration.payload.data, token = owner.accessToken;

  const vendor = await call("/api/v1/vendors", { method: "POST", token, body: { name: "Credit Note Vendor", defaultCurrency: "INR" }});
  assert.equal(vendor.status, 201, JSON.stringify(vendor.payload));
  const po = await call("/api/v1/purchase-orders", { method: "POST", token, body: {
    vendorId: vendor.payload.data.id, poNumber: "PO-CREDIT-001", orderDate: "2026-12-01", currency: "INR",
    lines: [{ description: "Monthly service", quantity: "14", unitPrice: "10.0000" }]
  }});
  assert.equal(po.status, 201, JSON.stringify(po.payload));
  const poLineId = po.payload.data.lines[0].id;
  const receipt = await call("/api/v1/goods-received", { method: "POST", token, body: {
    purchaseOrderId: po.payload.data.id, receiptNumber: "GRN-CREDIT-001",
    lines: [{ purchaseOrderLineId: poLineId, acceptedQuantity: "14", rejectedQuantity: "0" }]
  }});
  assert.equal(receipt.status, 201, JSON.stringify(receipt.payload));

  const invoiceBody = (number, qty) => ({
    vendorId: vendor.payload.data.id, purchaseOrderId: po.payload.data.id,
    invoiceNumber: number, invoiceDate: "2026-12-02", currency: "INR",
    subtotal: (Number(qty) * 10).toFixed(2), taxTotal: Number(qty).toFixed(2),
    additionalCharges: "0.00", totalAmount: (Number(qty) * 11).toFixed(2),
    lines: [{ purchaseOrderLineId: poLineId, description: "Monthly service", quantity: String(qty), unitPrice: "10.0000", taxAmount: Number(qty).toFixed(2) }]
  });
  const originalInvoice = await call("/api/v1/invoices", { method: "POST", token, body: invoiceBody("INV-CREDIT-ORIGINAL", 14) });
  assert.equal(originalInvoice.status, 201, JSON.stringify(originalInvoice.payload));
  const originalReconcile = await call("/api/v1/invoices/" + originalInvoice.payload.data.id + "/reconcile", {
    method: "POST", token, body: {}, headers: { "Idempotency-Key": "credit-original-reconcile" }
  });
  assert.equal(originalReconcile.status, 201, JSON.stringify(originalReconcile.payload));

  const invoiceRefs = await call("/api/v1/credit-notes/invoices", { token });
  assert.equal(invoiceRefs.status, 200, JSON.stringify(invoiceRefs.payload));
  const invoiceLineId = invoiceRefs.payload.data.items.find(item => item.id === originalInvoice.payload.data.id).lines[0].id;
  const draftBody = {
    invoiceId: originalInvoice.payload.data.id, creditNumber: "CN-CREDIT-001",
    creditDate: "2026-12-03", reason: "Partial service reversal requested by customer",
    currency: "INR", subtotal: "40.00", taxTotal: "4.00", totalAmount: "44.00",
    lines: [{ invoiceLineId, description: "Monthly service partial credit", quantity: "4", unitPrice: "10.0000", taxAmount: "4.00" }]
  };
  const draft = await call("/api/v1/credit-notes", { method: "POST", token, body: draftBody });
  assert.equal(draft.status, 201, JSON.stringify(draft.payload));
  assert.equal(draft.payload.data.status, "draft");

  const excessive = await call("/api/v1/credit-notes", { method: "POST", token, body: {
    ...draftBody, creditNumber: "CN-CREDIT-OVER", subtotal: "110.00", taxTotal: "11.00", totalAmount: "121.00",
    lines: [{ invoiceLineId, description: "Excess credit", quantity: "11", unitPrice: "10.0000", taxAmount: "11.00" }]
  }});
  assert.equal(excessive.status, 409);

  const beforePostInvoice = await call("/api/v1/invoices", { method: "POST", token, body: invoiceBody("INV-CREDIT-BEFORE-POST", 1) });
  assert.equal(beforePostInvoice.status, 201);
  const beforePostReconcile = await call("/api/v1/invoices/" + beforePostInvoice.payload.data.id + "/reconcile", {
    method: "POST", token, body: {}, headers: { "Idempotency-Key": "credit-before-post" }
  });
  assert.equal(beforePostReconcile.status, 201);
  assert.ok(beforePostReconcile.payload.data.exceptions.length > 0, "draft credits must not reduce billed quantity");
  await withTenant(owner.tenant.id, client => client.query(
    "UPDATE invoices SET status='void' WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id, beforePostInvoice.payload.data.id]
  ), owner.user.id);

  const posted = await call("/api/v1/credit-notes/" + draft.payload.data.id + "/post", { method: "POST", token });
  assert.equal(posted.status, 200, JSON.stringify(posted.payload));
  assert.equal(posted.payload.data.status, "posted");
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "UPDATE credit_notes SET reason='rewritten' WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id, draft.payload.data.id]
  ), owner.user.id), /posted credit notes are immutable/);
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "UPDATE credit_note_lines SET quantity=1 WHERE tenant_id=$1 AND credit_note_id=$2",
    [owner.tenant.id, draft.payload.data.id]
  ), owner.user.id), /lines in posted credit notes are immutable/);
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "INSERT INTO credit_note_lines(tenant_id,credit_note_id,invoice_line_id,purchase_order_line_id,description,quantity,unit_price,tax_amount) VALUES($1,$2,$3,$4,'late line',1,10,1)",
    [owner.tenant.id,draft.payload.data.id,invoiceLineId,poLineId]
  ), owner.user.id), /only draft credit notes can receive lines/);

  const afterPostInvoice = await call("/api/v1/invoices", { method: "POST", token, body: invoiceBody("INV-CREDIT-AFTER-POST", 4) });
  assert.equal(afterPostInvoice.status, 201);
  const afterPostReconcile = await call("/api/v1/invoices/" + afterPostInvoice.payload.data.id + "/reconcile", {
    method: "POST", token, body: {}, headers: { "Idempotency-Key": "credit-after-post" }
  });
  assert.equal(afterPostReconcile.status, 201, JSON.stringify(afterPostReconcile.payload));
  assert.equal(afterPostReconcile.payload.data.exceptions.length, 0, "posted credits must reduce billed quantity");

  const other = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Other Credit Note Tenant", email: "credit-other-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(other.status, 201);
  const hidden = await call("/api/v1/credit-notes/" + draft.payload.data.id, { token: other.payload.data.accessToken });
  assert.equal(hidden.status, 404);
  const isolated = await call("/api/v1/credit-notes", { token: other.payload.data.accessToken });
  assert.equal(isolated.status, 200); assert.equal(isolated.payload.data.total, 0);
});
