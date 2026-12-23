import {Router} from "express";
import {z} from "zod";
import {withTenant} from "../db/pool.js";
import {authenticate} from "../middleware/auth.js";
import {requirePermission} from "../middleware/permissions.js";
import {asyncRoute,ok,pagination} from "../lib/http.js";
import {badRequest} from "../lib/errors.js";
const router=Router();router.use(authenticate);
const date=z.string().date();
router.get("/spendguard",requirePermission("spend.read"),asyncRoute(async(req,res)=>{
 const from=req.query.from===undefined?null:date.safeParse(req.query.from);
 const to=req.query.to===undefined?null:date.safeParse(req.query.to);
 if(from&&!from.success)throw badRequest("Invalid report from date");
 if(to&&!to.success)throw badRequest("Invalid report to date");
 const fromDate=from?.data??null,toDate=to?.data??null;
 if(fromDate&&toDate&&fromDate>toDate)throw badRequest("Report from date must be on or before to date");
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async client=>{
  const summary=await client.query(`SELECT
   (SELECT count(*)::int FROM vendors WHERE status='active') AS "activeVendorCount",
   (SELECT count(*)::int FROM purchase_orders WHERE ($1::date IS NULL OR order_date >= $1) AND ($2::date IS NULL OR order_date <= $2)) AS "purchaseOrderCount",
   (SELECT count(*)::int FROM goods_receipts WHERE ($1::date IS NULL OR received_at >= $1) AND ($2::date IS NULL OR received_at < $2 + INTERVAL '1 day')) AS "goodsReceiptCount",
   (SELECT count(*)::int FROM invoices WHERE ($1::date IS NULL OR invoice_date >= $1) AND ($2::date IS NULL OR invoice_date <= $2)) AS "invoiceCount",
   (SELECT count(*)::int FROM reconciliation_runs WHERE ($1::date IS NULL OR created_at >= $1) AND ($2::date IS NULL OR created_at < $2 + INTERVAL '1 day')) AS "reconciliationRunCount",
   (SELECT count(*)::int FROM reconciliation_runs WHERE status='matched' AND ($1::date IS NULL OR created_at >= $1) AND ($2::date IS NULL OR created_at < $2 + INTERVAL '1 day')) AS "matchedRunCount",
   (SELECT count(*)::int FROM reconciliation_runs WHERE status='needs_review' AND ($1::date IS NULL OR created_at >= $1) AND ($2::date IS NULL OR created_at < $2 + INTERVAL '1 day')) AS "needsReviewRunCount",
   (SELECT count(*)::int FROM invoices i WHERE i.status<>'void' AND NOT EXISTS(SELECT 1 FROM reconciliation_runs r WHERE r.tenant_id=i.tenant_id AND r.invoice_id=i.id)
    AND ($1::date IS NULL OR i.invoice_date >= $1) AND ($2::date IS NULL OR i.invoice_date <= $2)) AS "unreconciledInvoiceCount",
   (SELECT count(*)::int FROM reconciliation_exceptions e JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
    WHERE e.review_status='open' AND ($1::date IS NULL OR r.created_at >= $1) AND ($2::date IS NULL OR r.created_at < $2 + INTERVAL '1 day')) AS "openExceptionCount",
   (SELECT count(*)::int FROM reconciliation_exceptions e JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
    WHERE e.review_status<>'open' AND ($1::date IS NULL OR r.created_at >= $1) AND ($2::date IS NULL OR r.created_at < $2 + INTERVAL '1 day')) AS "reviewedExceptionCount"`,[fromDate,toDate]);
  const exposure=await client.query(`SELECT r.currency,
   count(*) FILTER(WHERE e.review_status='open')::int AS "openExceptionCount",
   COALESCE(sum(e.exposure_value) FILTER(WHERE e.review_status='open'),0)::text AS "openDetectedExposure",
   count(*) FILTER(WHERE e.review_status<>'open')::int AS "reviewedExceptionCount",
   COALESCE(sum(e.exposure_value),0)::text AS "totalDetectedExposure"
   FROM reconciliation_exceptions e JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
   WHERE ($1::date IS NULL OR r.created_at >= $1) AND ($2::date IS NULL OR r.created_at < $2 + INTERVAL '1 day')
   GROUP BY r.currency ORDER BY r.currency`,[fromDate,toDate]);
  const count=await client.query(`SELECT count(*)::int AS total FROM reconciliation_exceptions e
   JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
   WHERE ($1::date IS NULL OR r.created_at >= $1) AND ($2::date IS NULL OR r.created_at < $2 + INTERVAL '1 day')`,[fromDate,toDate]);
  const exceptions=await client.query(`SELECT e.id,e.code,e.severity,e.expected_value AS "expectedValue",e.actual_value AS "actualValue",
   e.difference_value AS "differenceValue",e.exposure_value::text AS "detectedExposure",r.currency,
   e.review_status AS "reviewStatus",e.resolution_note AS "resolutionNote",e.created_at AS "createdAt",e.reviewed_at AS "reviewedAt",
   CASE WHEN e.reviewed_at IS NOT NULL THEN round(extract(epoch FROM (e.reviewed_at-e.created_at)))::int ELSE NULL END AS "reviewDurationSeconds",
   i.invoice_number AS "invoiceNumber",i.invoice_date AS "invoiceDate",v.name AS "vendorName",p.po_number AS "purchaseOrderNumber"
   FROM reconciliation_exceptions e JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
   JOIN invoices i ON i.tenant_id=r.tenant_id AND i.id=r.invoice_id
   JOIN vendors v ON v.tenant_id=i.tenant_id AND v.id=i.vendor_id
   JOIN purchase_orders p ON p.tenant_id=i.tenant_id AND p.id=i.purchase_order_id
   WHERE ($1::date IS NULL OR r.created_at >= $1) AND ($2::date IS NULL OR r.created_at < $2 + INTERVAL '1 day')
   ORDER BY CASE e.review_status WHEN 'open' THEN 0 ELSE 1 END,
   CASE e.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,e.created_at DESC
   LIMIT $3 OFFSET $4`,[fromDate,toDate,limit,offset]);
  return {summary:summary.rows[0],exposureByCurrency:exposure.rows,exceptions:exceptions.rows,totalExceptions:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,period:{from:fromDate,to:toDate},generatedAt:new Date().toISOString(),page,limit,pages:Math.ceil(result.totalExceptions/limit)});
}));
export default router;
