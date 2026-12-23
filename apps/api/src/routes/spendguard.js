import { Router } from "express";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import Decimal from "decimal.js";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute, ok, pagination } from "../lib/http.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { decimal, money, quantity, calculateRateExposure, sumLineAmounts } from "../lib/money.js";
import { writeAudit } from "../lib/audit.js";

const router = Router();
router.use(authenticate);

const vendorSchema = z.object({
  name: z.string().trim().min(2).max(160),
  taxId: z.string().trim().max(40).optional().nullable(),
  defaultCurrency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
  email: z.string().trim().email().max(254).optional().nullable()
});
const purchaseOrderSchema = z.object({
  vendorId: z.string().uuid(),
  contractId: z.string().uuid().nullable().optional(),
  poNumber: z.string().trim().min(1).max(80),
  orderDate: z.string().date(),
  currency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
  lines: z.array(z.object({
    description: z.string().trim().min(1).max(240),
    quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
    unitPrice: z.string().regex(/^\d+(\.\d{1,4})?$/),
    contractRateId: z.string().uuid().nullable().optional()
  })).min(1).max(500)
});
const grnSchema = z.object({
  purchaseOrderId: z.string().uuid(),
  receiptNumber: z.string().trim().min(1).max(80),
  receivedAt: z.string().datetime().optional(),
  lines: z.array(z.object({
    purchaseOrderLineId: z.string().uuid(),
    acceptedQuantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
    rejectedQuantity: z.string().regex(/^\d+(\.\d{1,4})?$/).default("0")
  })).min(1).max(500)
});
const invoiceSchema = z.object({
  vendorId: z.string().uuid(),
  purchaseOrderId: z.string().uuid(),
  invoiceNumber: z.string().trim().min(1).max(80),
  invoiceDate: z.string().date(),
  currency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
  subtotal: z.string().regex(/^\d+(\.\d{1,2})?$/),
  taxTotal: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0.00"),
  additionalCharges: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0.00"),
  totalAmount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  lines: z.array(z.object({
    purchaseOrderLineId: z.string().uuid(),
    description: z.string().trim().min(1).max(240),
    quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
    unitPrice: z.string().regex(/^\d+(\.\d{1,4})?$/),
    taxAmount: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0.00")
  })).min(1).max(500)
});

function parse(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest("Request validation failed", result.error.flatten());
  return result.data;
}
async function listRows(req, res, table, columns) {
  const { limit, offset, page } = pagination(req.query);
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const count = await client.query(`SELECT count(*)::int AS total FROM ${table}`);
    const rows = await client.query(`SELECT ${columns} FROM ${table} ORDER BY created_at DESC LIMIT $1 OFFSET $2`, [limit, offset]);
    return { rows: rows.rows, total: count.rows[0].total };
  }, req.auth.userId);
  ok(res, { items: result.rows, page, limit, total: result.total, pages: Math.ceil(result.total / limit) });
}

router.get("/vendors", requirePermission("spend.read"), asyncRoute(async (req, res) => {
  await listRows(req, res, "vendors", "id,name,tax_id,default_currency,email,status,created_at");
}));
router.post("/vendors", requirePermission("spend.write"), asyncRoute(async (req, res) => {
  const body = parse(vendorSchema, req.body);
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const created = await client.query(
      "INSERT INTO vendors (tenant_id,name,tax_id,default_currency,email,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,name,tax_id,default_currency,email,status,created_at",
      [req.auth.tenantId, body.name, body.taxId || null, body.defaultCurrency, body.email || null, req.auth.userId]
    );
    await writeAudit(client, { tenantId: req.auth.tenantId, actorId: req.auth.userId, action: "vendor.created", resourceType: "vendor", resourceId: created.rows[0].id, requestId: req.requestId });
    return created.rows[0];
  }, req.auth.userId);
  ok(res, result, 201);
}));

router.get("/purchase-orders", requirePermission("spend.read"), asyncRoute(async (req, res) => {
  const { limit, offset, page } = pagination(req.query);
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const count = await client.query("SELECT count(*)::int AS total FROM purchase_orders");
    const rows = await client.query(
      `SELECT p.id,p.vendor_id,p.contract_id,c.contract_number,p.po_number,p.order_date,p.currency,p.status,p.created_at,v.name AS vendor_name,
              COALESCE((SELECT json_agg(json_build_object(
                'id',pol.id,'description',pol.description,'orderedQuantity',pol.ordered_quantity::text,
                'unitPrice',pol.unit_price::text,'contractRateId',pol.contract_rate_id,
                'contractRateCode',pol.contract_rate_code,'contractRateUnit',pol.contract_rate_unit
              ) ORDER BY pol.created_at) FROM purchase_order_lines pol WHERE pol.tenant_id=p.tenant_id AND pol.purchase_order_id=p.id),'[]'::json) AS lines
       FROM purchase_orders p JOIN vendors v ON v.tenant_id=p.tenant_id AND v.id=p.vendor_id
       LEFT JOIN vendor_contracts c ON c.tenant_id=p.tenant_id AND c.id=p.contract_id
       ORDER BY p.created_at DESC LIMIT $1 OFFSET $2`, [limit, offset]
    );
    return { rows: rows.rows, total: count.rows[0].total };
  }, req.auth.userId);
  ok(res, { items: result.rows, page, limit, total: result.total, pages: Math.ceil(result.total / limit) });
}));
router.post("/purchase-orders", requirePermission("spend.write"), asyncRoute(async (req, res) => {
  const body = parse(purchaseOrderSchema, req.body);
  for (const line of body.lines) {
    if (decimal(line.quantity).lte(0) || decimal(line.unitPrice).lt(0)) throw badRequest("PO quantities must be positive and prices cannot be negative");
  }
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const vendor = await client.query("SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2 AND status='active'", [req.auth.tenantId, body.vendorId]);
    if (!vendor.rowCount) throw notFound("Vendor not found");
    let contract = null;
    if (body.contractId) {
      const found = await client.query(
        "SELECT id,vendor_id,currency,status,valid_from,valid_to FROM vendor_contracts WHERE tenant_id=$1 AND id=$2",
        [req.auth.tenantId, body.contractId]
      );
      if (!found.rowCount) throw notFound("Vendor contract not found");
      contract = found.rows[0];
      if (contract.status !== "active") throw badRequest("Purchase orders require an active vendor contract");
      if (contract.vendor_id !== body.vendorId) throw badRequest("Selected contract belongs to another vendor");
      if (contract.currency !== body.currency) throw badRequest("PO currency must match the contract currency");
      if (body.orderDate < contract.valid_from || (contract.valid_to && body.orderDate > contract.valid_to)) throw badRequest("Contract is not valid on the PO order date");
    }
    const lineSnapshots = [];
    for (const line of body.lines) {
      if (contract) {
        if (!line.contractRateId) throw badRequest("Every contract-backed PO line must select an effective contract rate");
        const rate = await client.query(
          "SELECT id,rate_code,unit,unit_rate::text,effective_from,effective_to FROM contract_rates WHERE tenant_id=$1 AND contract_id=$2 AND id=$3 AND effective_from<=$4 AND (effective_to IS NULL OR effective_to>=$4)",
          [req.auth.tenantId, contract.id, line.contractRateId, body.orderDate]
        );
        if (!rate.rowCount) throw badRequest("A selected rate does not belong to the contract or is not effective on the PO date");
        if (!decimal(line.unitPrice).eq(rate.rows[0].unit_rate)) throw badRequest("PO line unit price must exactly match its selected contract rate");
        lineSnapshots.push({
          contractRateId: rate.rows[0].id,
          contractUnitRate: rate.rows[0].unit_rate,
          contractRateCode: rate.rows[0].rate_code,
          contractRateUnit: rate.rows[0].unit
        });
      } else {
        if (line.contractRateId) throw badRequest("A contract rate cannot be used without selecting a contract");
        lineSnapshots.push({contractRateId:null,contractUnitRate:null,contractRateCode:null,contractRateUnit:null});
      }
    }
    const po = await client.query(
      "INSERT INTO purchase_orders (tenant_id,vendor_id,contract_id,po_number,order_date,currency,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,po_number,order_date,currency,status,created_at,contract_id",
      [req.auth.tenantId, body.vendorId, contract?.id ?? null, body.poNumber, body.orderDate, body.currency, req.auth.userId]
    );
    const lines = [];
    for (const [index,line] of body.lines.entries()) {
      const snapshot = lineSnapshots[index];
      const inserted = await client.query(
        "INSERT INTO purchase_order_lines (tenant_id,purchase_order_id,description,ordered_quantity,unit_price,contract_rate_id,contract_unit_rate,contract_rate_code,contract_rate_unit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,description,ordered_quantity::text,unit_price::text,contract_rate_id,contract_rate_code,contract_rate_unit",
        [req.auth.tenantId, po.rows[0].id, line.description, quantity(line.quantity), line.unitPrice,snapshot.contractRateId,snapshot.contractUnitRate,snapshot.contractRateCode,snapshot.contractRateUnit]
      );
      lines.push(inserted.rows[0]);
    }
    await writeAudit(client, { tenantId: req.auth.tenantId, actorId: req.auth.userId, action: "purchase_order.created", resourceType: "purchase_order", resourceId: po.rows[0].id, requestId: req.requestId });
    return { ...po.rows[0], vendorId: body.vendorId, lines };
  }, req.auth.userId);
  ok(res, result, 201);
}));

router.get("/goods-received", requirePermission("spend.read"), asyncRoute(async (req, res) => {
  await listRows(req, res, "goods_receipts", "id,purchase_order_id,receipt_number,received_at,status,created_at");
}));
router.post("/goods-received", requirePermission("spend.write"), asyncRoute(async (req, res) => {
  const body = parse(grnSchema, req.body);
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const po = await client.query("SELECT id FROM purchase_orders WHERE tenant_id=$1 AND id=$2", [req.auth.tenantId, body.purchaseOrderId]);
    if (!po.rowCount) throw notFound("Purchase order not found");
    const receipt = await client.query(
      "INSERT INTO goods_receipts (tenant_id,purchase_order_id,receipt_number,received_at,created_by) VALUES ($1,$2,$3,COALESCE($4,now()),$5) RETURNING id,receipt_number,received_at,status",
      [req.auth.tenantId, body.purchaseOrderId, body.receiptNumber, body.receivedAt ?? null, req.auth.userId]
    );
    const lines = [];
    for (const line of body.lines) {
      if (decimal(line.acceptedQuantity).lt(0) || decimal(line.rejectedQuantity).lt(0)) throw badRequest("Receipt quantities cannot be negative");
      const poLine = await client.query(
        "SELECT id FROM purchase_order_lines WHERE tenant_id=$1 AND purchase_order_id=$2 AND id=$3",
        [req.auth.tenantId, body.purchaseOrderId, line.purchaseOrderLineId]
      );
      if (!poLine.rowCount) throw badRequest("A receipt line does not belong to the selected purchase order");
      const inserted = await client.query(
        "INSERT INTO goods_receipt_lines (tenant_id,goods_receipt_id,purchase_order_id,purchase_order_line_id,accepted_quantity,rejected_quantity) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,purchase_order_line_id,accepted_quantity::text,rejected_quantity::text",
        [req.auth.tenantId, receipt.rows[0].id, body.purchaseOrderId, line.purchaseOrderLineId, quantity(line.acceptedQuantity), quantity(line.rejectedQuantity)]
      );
      lines.push(inserted.rows[0]);
    }
    await writeAudit(client, { tenantId: req.auth.tenantId, actorId: req.auth.userId, action: "goods_receipt.created", resourceType: "goods_receipt", resourceId: receipt.rows[0].id, requestId: req.requestId });
    return { ...receipt.rows[0], lines };
  }, req.auth.userId);
  ok(res, result, 201);
}));

router.get("/invoices", requirePermission("spend.read"), asyncRoute(async (req, res) => {
  const { limit, offset, page } = pagination(req.query);
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const count = await client.query("SELECT count(*)::int AS total FROM invoices");
    const rows = await client.query(
      `SELECT i.id,i.invoice_number,i.invoice_date,i.currency,i.total_amount::text,i.status,i.created_at,v.name AS vendor_name,
              p.po_number,(SELECT count(*)::int FROM reconciliation_exceptions e JOIN reconciliation_runs r ON r.id=e.run_id AND r.tenant_id=e.tenant_id WHERE r.invoice_id=i.id AND r.tenant_id=i.tenant_id) AS exception_count
       FROM invoices i JOIN vendors v ON v.tenant_id=i.tenant_id AND v.id=i.vendor_id
       JOIN purchase_orders p ON p.tenant_id=i.tenant_id AND p.id=i.purchase_order_id
       ORDER BY i.created_at DESC LIMIT $1 OFFSET $2`, [limit, offset]
    );
    return { rows: rows.rows, total: count.rows[0].total };
  }, req.auth.userId);
  ok(res, { items: result.rows, page, limit, total: result.total, pages: Math.ceil(result.total / limit) });
}));
router.post("/invoices", requirePermission("spend.write"), asyncRoute(async (req, res) => {
  const body = parse(invoiceSchema, req.body);
  for (const line of body.lines) {
    if (decimal(line.quantity).lte(0) || decimal(line.unitPrice).lt(0)) throw badRequest("Invoice quantities must be positive and prices cannot be negative");
  }
  const computedSubtotal = sumLineAmounts(body.lines);
  if (computedSubtotal.minus(decimal(body.subtotal)).abs().gt("0.01")) throw badRequest("Invoice subtotal does not equal the sum of its lines");
  const computedTax = body.lines.reduce((total, line) => total.plus(decimal(line.taxAmount)), new Decimal(0));
  if (computedTax.minus(decimal(body.taxTotal)).abs().gt("0.01")) throw badRequest("Invoice tax total does not equal the sum of its line tax amounts");
  const computedTotal = computedSubtotal.plus(decimal(body.taxTotal)).plus(decimal(body.additionalCharges));
  if (computedTotal.minus(decimal(body.totalAmount)).abs().gt("0.01")) throw badRequest("Invoice total does not equal subtotal, tax and additional charges");

  const result = await withTenant(req.auth.tenantId, async (client) => {
    const po = await client.query("SELECT id,vendor_id FROM purchase_orders WHERE tenant_id=$1 AND id=$2", [req.auth.tenantId, body.purchaseOrderId]);
    if (!po.rowCount || po.rows[0].vendor_id !== body.vendorId) throw badRequest("Selected purchase order does not belong to the selected vendor");
    for (const line of body.lines) {
      const poLine = await client.query("SELECT id FROM purchase_order_lines WHERE tenant_id=$1 AND purchase_order_id=$2 AND id=$3", [req.auth.tenantId, body.purchaseOrderId, line.purchaseOrderLineId]);
      if (!poLine.rowCount) throw badRequest("An invoice line does not belong to the selected purchase order");
    }
    const invoiceId = randomUUID();
    const inserted = await client.query(
      `INSERT INTO invoices
       (id,tenant_id,vendor_id,purchase_order_id,invoice_number,normalized_invoice_number,invoice_date,currency,subtotal,tax_total,additional_charges,total_amount,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id,invoice_number,invoice_date,currency,subtotal::text,tax_total::text,additional_charges::text,total_amount::text,status,created_at`,
      [invoiceId, req.auth.tenantId, body.vendorId, body.purchaseOrderId, body.invoiceNumber, body.invoiceNumber.trim().toLowerCase().replace(/\s+/g, ""), body.invoiceDate, body.currency, money(body.subtotal), money(body.taxTotal), money(body.additionalCharges), money(body.totalAmount), req.auth.userId]
    );
    for (const line of body.lines) {
      await client.query(
        `INSERT INTO invoice_lines (tenant_id,invoice_id,purchase_order_id,purchase_order_line_id,description,quantity,unit_price,tax_amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [req.auth.tenantId, invoiceId, body.purchaseOrderId, line.purchaseOrderLineId, line.description, quantity(line.quantity), line.unitPrice, money(line.taxAmount)]
      );
    }
    await writeAudit(client, { tenantId: req.auth.tenantId, actorId: req.auth.userId, action: "invoice.submitted", resourceType: "invoice", resourceId: invoiceId, requestId: req.requestId });
    return inserted.rows[0];
  }, req.auth.userId).catch((error) => {
    if (error.code === "23505") throw conflict("An invoice with this vendor and invoice number already exists");
    throw error;
  });
  ok(res, result, 201);
}));

async function reconcile(client, { tenantId, userId, invoiceId, requestId }) {
  const invoiceResult = await client.query(
    "SELECT i.*,p.currency AS po_currency FROM invoices i JOIN purchase_orders p ON p.tenant_id=i.tenant_id AND p.id=i.purchase_order_id WHERE i.tenant_id=$1 AND i.id=$2 FOR UPDATE OF i",
    [tenantId, invoiceId]
  );
  if (!invoiceResult.rowCount) throw notFound("Invoice not found");
  const invoice = invoiceResult.rows[0];
  const lineResult = await client.query(
    `SELECT il.id AS invoice_line_id,il.purchase_order_line_id,il.quantity::text AS invoice_quantity,il.unit_price::text AS invoice_unit_price,
            pol.ordered_quantity::text AS ordered_quantity,pol.unit_price::text AS po_unit_price,
            pol.contract_rate_id,pol.contract_unit_rate::text AS contract_unit_rate,pol.contract_rate_code,pol.contract_rate_unit,
            COALESCE(receipts.accepted_quantity,0)::text AS accepted_quantity,
            COALESCE(billed.billed_quantity,0)::text AS previously_billed_quantity
     FROM invoice_lines il
     JOIN purchase_order_lines pol ON pol.tenant_id=il.tenant_id AND pol.id=il.purchase_order_line_id
     LEFT JOIN (
       SELECT grl.purchase_order_line_id,SUM(grl.accepted_quantity) AS accepted_quantity
       FROM goods_receipt_lines grl JOIN goods_receipts gr ON gr.tenant_id=grl.tenant_id AND gr.id=grl.goods_receipt_id
       WHERE grl.tenant_id=$1 AND gr.purchase_order_id=$3 AND gr.status='accepted'
       GROUP BY grl.purchase_order_line_id
     ) receipts ON receipts.purchase_order_line_id=il.purchase_order_line_id
     LEFT JOIN (
       SELECT il2.purchase_order_line_id,GREATEST(SUM(il2.quantity-COALESCE((SELECT SUM(cnl.quantity) FROM credit_note_lines cnl JOIN credit_notes cn ON cn.tenant_id=cnl.tenant_id AND cn.id=cnl.credit_note_id WHERE cnl.tenant_id=il2.tenant_id AND cnl.invoice_line_id=il2.id AND cn.status='posted'),0)),0) AS billed_quantity
       FROM invoice_lines il2 JOIN invoices i2 ON i2.tenant_id=il2.tenant_id AND i2.id=il2.invoice_id
       WHERE il2.tenant_id=$1 AND i2.purchase_order_id=$3 AND i2.id<>$2 AND i2.status<>'void'
       GROUP BY il2.purchase_order_line_id
     ) billed ON billed.purchase_order_line_id=il.purchase_order_line_id
     WHERE il.tenant_id=$1 AND il.invoice_id=$2 ORDER BY il.id`,
    [tenantId, invoiceId, invoice.purchase_order_id]
  );

  const exceptions = [];
  const evidenceBase = { invoiceId, purchaseOrderId: invoice.purchase_order_id };
  if (invoice.currency !== invoice.po_currency) {
    exceptions.push({ code: "CURRENCY_MISMATCH", severity: "high", expected: invoice.po_currency, actual: invoice.currency, difference: null, exposure: null, evidence: evidenceBase });
  }

  for (const line of lineResult.rows) {
    const qty = decimal(line.invoice_quantity);
    const invoiceRate = decimal(line.invoice_unit_price);
    const poRate = decimal(line.po_unit_price);
    if (invoiceRate.minus(poRate).abs().gt("0.01")) {
      exceptions.push({
        code: line.contract_rate_id ? "CONTRACT_RATE_MISMATCH" : "RATE_MISMATCH",
        severity: "high", expected: line.po_unit_price, actual: line.invoice_unit_price,
        difference: money(invoiceRate.minus(poRate).toString()), exposure: calculateRateExposure(qty.toString(), invoiceRate.toString(), poRate.toString()).toFixed(2),
        evidence: {
          ...evidenceBase, invoiceLineId: line.invoice_line_id, purchaseOrderLineId: line.purchase_order_line_id,
          contractRateId: line.contract_rate_id, contractRateCode: line.contract_rate_code,
          contractRateUnit: line.contract_rate_unit, contractUnitRate: line.contract_unit_rate
        }
      });
    }
  }

  // Aggregate lines per PO line before the accepted-quantity check so split invoice lines
  // cannot each consume the full remaining receipt quantity.
  const quantitiesByPoLine = new Map();
  for (const line of lineResult.rows) {
    const existing = quantitiesByPoLine.get(line.purchase_order_line_id) ?? {
      quantity: new Decimal(0),
      orderedQuantity: decimal(line.ordered_quantity),
      acceptedQuantity: decimal(line.accepted_quantity),
      previouslyBilledQuantity: decimal(line.previously_billed_quantity),
      poRate: decimal(line.po_unit_price),
      invoiceLineIds: []
    };
    existing.quantity = existing.quantity.plus(decimal(line.invoice_quantity));
    existing.invoiceLineIds.push(line.invoice_line_id);
    quantitiesByPoLine.set(line.purchase_order_line_id, existing);
  }
  for (const [purchaseOrderLineId, item] of quantitiesByPoLine) {
    if (item.acceptedQuantity.gt(item.orderedQuantity)) {
      const excessReceived = item.acceptedQuantity.minus(item.orderedQuantity);
      exceptions.push({
        code: "ACCEPTED_RECEIPT_EXCEEDS_ORDERED", severity: "high",
        expected: quantity(item.orderedQuantity.toString()), actual: quantity(item.acceptedQuantity.toString()),
        difference: quantity(excessReceived.toString()),
        exposure: money(excessReceived.times(item.poRate).toString()),
        evidence: { ...evidenceBase, purchaseOrderLineId }
      });
    }
    const available = Decimal.max(item.acceptedQuantity.minus(item.previouslyBilledQuantity), 0);
    if (item.quantity.gt(available)) {
      const excess = item.quantity.minus(available);
      exceptions.push({
        code: "QUANTITY_EXCEEDS_ACCEPTED", severity: "high",
        expected: quantity(available.toString()), actual: quantity(item.quantity.toString()),
        difference: quantity(excess.toString()), exposure: money(excess.times(item.poRate).toString()),
        evidence: {
          ...evidenceBase, invoiceLineIds: item.invoiceLineIds, purchaseOrderLineId,
          acceptedQuantity: quantity(item.acceptedQuantity.toString()),
          previouslyBilledQuantity: quantity(item.previouslyBilledQuantity.toString())
        }
      });
    }
  }

  const calculatedSubtotal = sumLineAmounts(lineResult.rows.map((line) => ({ quantity: line.invoice_quantity, unitPrice: line.invoice_unit_price })));
  const invoiceSubtotal = decimal(invoice.subtotal);
  if (calculatedSubtotal.minus(invoiceSubtotal).abs().gt("0.01")) {
    exceptions.push({ code: "HEADER_SUBTOTAL_MISMATCH", severity: "medium", expected: money(calculatedSubtotal.toString()), actual: money(invoiceSubtotal.toString()), difference: money(invoiceSubtotal.minus(calculatedSubtotal).toString()), exposure: money(invoiceSubtotal.minus(calculatedSubtotal).abs().toString()), evidence: evidenceBase });
  }
  const expectedTotal = invoiceSubtotal.plus(decimal(invoice.tax_total)).plus(decimal(invoice.additional_charges));
  if (expectedTotal.minus(decimal(invoice.total_amount)).abs().gt("0.01")) {
    exceptions.push({ code: "HEADER_TOTAL_MISMATCH", severity: "medium", expected: money(expectedTotal.toString()), actual: money(invoice.total_amount), difference: money(decimal(invoice.total_amount).minus(expectedTotal).toString()), exposure: money(decimal(invoice.total_amount).minus(expectedTotal).abs().toString()), evidence: evidenceBase });
  }

  const exposure = exceptions.reduce((sum, item) => sum.plus(item.exposure ? decimal(item.exposure) : 0), new Decimal(0));
  const runId = randomUUID();
  const status = exceptions.length ? "needs_review" : "matched";
  await client.query(
    "INSERT INTO reconciliation_runs (id,tenant_id,invoice_id,initiated_by,status,exception_count,exposure_amount,currency) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [runId, tenantId, invoiceId, userId, status, exceptions.length, money(exposure.toString()), invoice.currency]
  );
  for (const item of exceptions) {
    await client.query(
      `INSERT INTO reconciliation_exceptions
       (tenant_id,run_id,code,severity,expected_value,actual_value,difference_value,exposure_value,evidence)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [tenantId, runId, item.code, item.severity, item.expected == null ? null : String(item.expected), item.actual == null ? null : String(item.actual), item.difference == null ? null : String(item.difference), item.exposure ? money(item.exposure) : null, JSON.stringify(item.evidence)]
    );
  }
  await writeAudit(client, { tenantId, actorId: userId, action: "invoice.reconciled", resourceType: "invoice", resourceId: invoiceId, requestId, metadata: { runId, status, exceptionCount: exceptions.length } });
  return { id: runId, invoiceId, status, exceptionCount: exceptions.length, exposureAmount: money(exposure.toString()), currency: invoice.currency, exceptions };
}

router.post("/invoices/:invoiceId/reconcile", requirePermission("spend.review"), asyncRoute(async (req, res) => {
  const parsedId = z.string().uuid().safeParse(req.params.invoiceId);
  if (!parsedId.success) throw badRequest("Invalid invoice identifier");
  const key = req.get("idempotency-key");
  if (!key || key.length < 8 || key.length > 128) throw badRequest("An Idempotency-Key header between 8 and 128 characters is required");
  const requestHash = createHash("sha256").update(JSON.stringify({ invoiceId: parsedId.data })).digest("hex");
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const created = await client.query(
      `INSERT INTO idempotency_keys (tenant_id,actor_id,operation,idempotency_key,request_hash)
       VALUES ($1,$2,'invoice.reconcile',$3,$4)
       ON CONFLICT (tenant_id,actor_id,operation,idempotency_key) DO NOTHING RETURNING id`,
      [req.auth.tenantId, req.auth.userId, key, requestHash]
    );
    if (!created.rowCount) {
      const existing = await client.query(
        "SELECT request_hash,response_body FROM idempotency_keys WHERE tenant_id=$1 AND actor_id=$2 AND operation='invoice.reconcile' AND idempotency_key=$3 FOR UPDATE",
        [req.auth.tenantId, req.auth.userId, key]
      );
      if (existing.rows[0].request_hash !== requestHash) throw conflict("Idempotency key was already used with a different request");
      if (!existing.rows[0].response_body) throw conflict("An operation with this idempotency key is still being processed");
      return existing.rows[0].response_body;
    }
    const response = await reconcile(client, { tenantId: req.auth.tenantId, userId: req.auth.userId, invoiceId: parsedId.data, requestId: req.requestId });
    await client.query(
      "UPDATE idempotency_keys SET response_body=$5::jsonb,completed_at=now() WHERE tenant_id=$1 AND actor_id=$2 AND operation='invoice.reconcile' AND idempotency_key=$3 AND request_hash=$4",
      [req.auth.tenantId, req.auth.userId, key, requestHash, JSON.stringify(response)]
    );
    return response;
  }, req.auth.userId);
  ok(res, result, 201);
}));

router.get("/reconciliations/:runId", requirePermission("spend.read"), asyncRoute(async (req, res) => {
  const parsedId = z.string().uuid().safeParse(req.params.runId);
  if (!parsedId.success) throw badRequest("Invalid reconciliation identifier");
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const run = await client.query("SELECT id,invoice_id,status,exception_count,exposure_amount::text,currency,created_at FROM reconciliation_runs WHERE tenant_id=$1 AND id=$2", [req.auth.tenantId, parsedId.data]);
    if (!run.rowCount) throw notFound("Reconciliation not found");
    const exceptions = await client.query("SELECT id,code,severity,expected_value,actual_value,difference_value,exposure_value::text,evidence,review_status,resolution_note,reviewed_at FROM reconciliation_exceptions WHERE tenant_id=$1 AND run_id=$2 ORDER BY created_at", [req.auth.tenantId, parsedId.data]);
    return { ...run.rows[0], exceptions: exceptions.rows };
  }, req.auth.userId);
  ok(res, result);
}));

router.post("/reconciliation-exceptions/:exceptionId/resolve", requirePermission("spend.review"), asyncRoute(async (req, res) => {
  const parsedId = z.string().uuid().safeParse(req.params.exceptionId);
  const body = z.object({ resolutionNote: z.string().trim().min(8).max(2000), resolution: z.enum(["resolved", "accepted_risk"]) }).safeParse(req.body);
  if (!parsedId.success || !body.success) throw badRequest("Invalid exception resolution data", body.success ? undefined : body.error.flatten());
  const result = await withTenant(req.auth.tenantId, async (client) => {
    const updated = await client.query(
      `UPDATE reconciliation_exceptions SET review_status=$3,resolution_note=$4,reviewed_by=$5,reviewed_at=now()
       WHERE tenant_id=$1 AND id=$2 AND review_status='open'
       RETURNING id,run_id,code,review_status,resolution_note,reviewed_at`,
      [req.auth.tenantId, parsedId.data, body.data.resolution, body.data.resolutionNote, req.auth.userId]
    );
    if (!updated.rowCount) throw notFound("Open reconciliation exception not found");
    await writeAudit(client, { tenantId: req.auth.tenantId, actorId: req.auth.userId, action: "reconciliation_exception.resolved", resourceType: "reconciliation_exception", resourceId: parsedId.data, requestId: req.requestId, metadata: { resolution: body.data.resolution } });
    return updated.rows[0];
  }, req.auth.userId);
  ok(res, result);
}));

export default router;
