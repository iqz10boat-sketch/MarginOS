import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("SpendGuard contract rates are effective-dated, immutable and enforced through invoice reconciliation", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await pool.end(); });

  async function call(path, { method = "GET", body, token, headers = {} } = {}) {
    const requestHeaders = new Headers(headers);
    if (token) requestHeaders.set("Authorization", "Bearer " + token);
    if (body !== undefined) requestHeaders.set("Content-Type", "application/json");
    const response = await fetch(base + path, {
      method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  const registration = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Contract Rate Test", email: "contract-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(registration.status, 201, JSON.stringify(registration.payload));
  const owner = registration.payload.data;
  const vendor = await call("/api/v1/vendors", { method: "POST", token: owner.accessToken, body: {
    name: "Contracted Delivery Partner", defaultCurrency: "INR"
  }});
  assert.equal(vendor.status, 201, JSON.stringify(vendor.payload));

  const contract = await call("/api/v1/contracts", { method: "POST", token: owner.accessToken, body: {
    vendorId: vendor.payload.data.id, contractNumber: "DELIVERY-2026",
    validFrom: "2026-01-01", validTo: "2026-12-31", currency: "INR"
  }});
  assert.equal(contract.status, 201, JSON.stringify(contract.payload));
  const contractId = contract.payload.data.id;

  const firstRate = await call("/api/v1/contracts/" + contractId + "/rates", { method: "POST", token: owner.accessToken, body: {
    rateCode: "DELIVERY-STANDARD", description: "Standard delivery", unit: "delivery",
    unitRate: "50.0000", effectiveFrom: "2026-01-01", effectiveTo: "2026-06-30"
  }});
  assert.equal(firstRate.status, 201, JSON.stringify(firstRate.payload));
  const secondRate = await call("/api/v1/contracts/" + contractId + "/rates", { method: "POST", token: owner.accessToken, body: {
    rateCode: "DELIVERY-STANDARD", description: "Standard delivery", unit: "delivery",
    unitRate: "55.0000", effectiveFrom: "2026-07-01", effectiveTo: "2026-12-31"
  }});
  assert.equal(secondRate.status, 201, JSON.stringify(secondRate.payload));
  const overlap = await call("/api/v1/contracts/" + contractId + "/rates", { method: "POST", token: owner.accessToken, body: {
    rateCode: "DELIVERY-STANDARD", description: "Overlapping rate", unit: "delivery",
    unitRate: "60.0000", effectiveFrom: "2026-06-15", effectiveTo: "2026-08-01"
  }});
  assert.equal(overlap.status, 409);

  const active = await call("/api/v1/contracts/" + contractId + "/status", { method: "PATCH", token: owner.accessToken, body: { status: "active" }});
  assert.equal(active.status, 200, JSON.stringify(active.payload));
  const lateRate = await call("/api/v1/contracts/" + contractId + "/rates", { method: "POST", token: owner.accessToken, body: {
    rateCode: "DELIVERY-EXPRESS", description: "Express delivery", unit: "delivery",
    unitRate: "80.0000", effectiveFrom: "2026-09-01", effectiveTo: "2026-12-31"
  }});
  assert.equal(lateRate.status, 409);

  const wrongPrice = await call("/api/v1/purchase-orders", { method: "POST", token: owner.accessToken, body: {
    vendorId: vendor.payload.data.id, contractId, poNumber: "PO-CONTRACT-WRONG",
    orderDate: "2026-09-01", currency: "INR",
    lines: [{ description: "Standard delivery", quantity: "2", unitPrice: "54.0000", contractRateId: secondRate.payload.data.id }]
  }});
  assert.equal(wrongPrice.status, 400);

  const po = await call("/api/v1/purchase-orders", { method: "POST", token: owner.accessToken, body: {
    vendorId: vendor.payload.data.id, contractId, poNumber: "PO-CONTRACT-001",
    orderDate: "2026-09-01", currency: "INR",
    lines: [{ description: "Standard delivery", quantity: "2", unitPrice: "55.0000", contractRateId: secondRate.payload.data.id }]
  }});
  assert.equal(po.status, 201, JSON.stringify(po.payload));
  assert.equal(po.payload.data.lines[0].contract_rate_code, "DELIVERY-STANDARD");
  const poLineId = po.payload.data.lines[0].id;

  const listed = await call("/api/v1/purchase-orders?page=1&limit=50", { token: owner.accessToken });
  assert.equal(listed.status, 200);
  const listedPO = listed.payload.data.items.find(item => item.id === po.payload.data.id);
  assert.equal(listedPO.contract_number, "DELIVERY-2026");
  assert.equal(listedPO.lines[0].contractRateId, secondRate.payload.data.id);

  const receipt = await call("/api/v1/goods-received", { method: "POST", token: owner.accessToken, body: {
    purchaseOrderId: po.payload.data.id, receiptNumber: "GRN-CONTRACT-001",
    lines: [{ purchaseOrderLineId: poLineId, acceptedQuantity: "2", rejectedQuantity: "0" }]
  }});
  assert.equal(receipt.status, 201, JSON.stringify(receipt.payload));

  const invoice = await call("/api/v1/invoices", { method: "POST", token: owner.accessToken, body: {
    vendorId: vendor.payload.data.id, purchaseOrderId: po.payload.data.id,
    invoiceNumber: "INV-CONTRACT-001", invoiceDate: "2026-09-02", currency: "INR",
    subtotal: "112.00", taxTotal: "0.00", additionalCharges: "0.00", totalAmount: "112.00",
    lines: [{ purchaseOrderLineId: poLineId, description: "Standard delivery", quantity: "2", unitPrice: "56.0000", taxAmount: "0.00" }]
  }});
  assert.equal(invoice.status, 201, JSON.stringify(invoice.payload));
  const reconciliation = await call("/api/v1/invoices/" + invoice.payload.data.id + "/reconcile", {
    method: "POST", token: owner.accessToken, headers: { "Idempotency-Key": "contract-rate-check-001" }, body: {}
  });
  assert.equal(reconciliation.status, 201, JSON.stringify(reconciliation.payload));
  assert.equal(reconciliation.payload.data.exceptions.some(item => item.code === "CONTRACT_RATE_MISMATCH"), true);
  const detail = await call("/api/v1/reconciliations/" + reconciliation.payload.data.id, { token: owner.accessToken });
  assert.equal(detail.status, 200);
  const rateException = detail.payload.data.exceptions.find(item => item.code === "CONTRACT_RATE_MISMATCH");
  assert.ok(rateException);
  assert.equal(rateException.evidence.contractRateId, secondRate.payload.data.id);

  const other = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Other Contract Tenant", email: "contract-other-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(other.status, 201);
  const hidden = await call("/api/v1/contracts", { token: other.payload.data.accessToken });
  assert.equal(hidden.status, 200);
  assert.equal(hidden.payload.data.total, 0);
});
