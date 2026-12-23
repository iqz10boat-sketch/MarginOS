import { Router } from "express";
import { z } from "zod";
import Decimal from "decimal.js";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute, ok, pagination } from "../lib/http.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { writeAudit } from "../lib/audit.js";

const router=Router();
router.use(authenticate);
const amount=z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const qty=z.string().regex(/^\d{1,14}(\.\d{1,4})?$/);
const schema=z.object({
  invoiceId:z.string().uuid(),
  creditNumber:z.string().trim().min(1).max(80),
  creditDate:z.string().date(),
  reason:z.string().trim().min(8).max(1000),
  currency:z.string().regex(/^[A-Z]{3}$/),
  subtotal:amount,taxTotal:amount,totalAmount:amount,
  lines:z.array(z.object({
    invoiceLineId:z.string().uuid(),
    description:z.string().trim().min(1).max(240),
    quantity:qty,
    unitPrice:z.string().regex(/^\d{1,14}(\.\d{1,4})?$/),
    taxAmount:amount
  }).strict()).min(1).max(500)
}).strict().superRefine((body,ctx)=>{
  const seen=new Set();
  for(const line of body.lines){
    if(seen.has(line.invoiceLineId))ctx.addIssue({code:"custom",path:["lines"],message:"Each invoice line can appear only once"});
    seen.add(line.invoiceLineId);
  }
});
const D=value=>new Decimal(value);
const fixed=(value,places=2)=>D(value).toDecimalPlaces(places,Decimal.ROUND_HALF_UP).toFixed(places);
const sum=(values)=>values.reduce((total,value)=>total.plus(value),new Decimal(0));
const lineSubtotal=lines=>lines.reduce((total,line)=>total.plus(D(line.quantity).times(line.unitPrice).toDecimalPlaces(2,Decimal.ROUND_HALF_UP)),new Decimal(0));

async function getOriginalLines(client,tenantId,invoiceId,lineIds,statuses,excludeNoteId=null){
  const result=await client.query(
    "SELECT il.id AS invoice_line_id,il.quantity::text AS invoiced_quantity,il.unit_price::text AS invoice_unit_price,il.tax_amount::text AS invoice_tax_amount,COALESCE((SELECT SUM(cnl.quantity) FROM credit_note_lines cnl JOIN credit_notes cn ON cn.tenant_id=cnl.tenant_id AND cn.id=cnl.credit_note_id WHERE cnl.tenant_id=il.tenant_id AND cnl.invoice_line_id=il.id AND cn.status=ANY($4::text[]) AND ($5::uuid IS NULL OR cn.id<>$5)),0)::text AS credited_quantity FROM invoice_lines il WHERE il.tenant_id=$1 AND il.invoice_id=$2 AND il.id=ANY($3::uuid[]) FOR UPDATE",
    [tenantId,invoiceId,lineIds,statuses,excludeNoteId]
  );
  return new Map(result.rows.map(row=>[row.invoice_line_id,row]));
}

router.get("/invoices",requirePermission("spend.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async client=>{
  const count=await client.query("SELECT count(*)::int AS total FROM invoices WHERE status<>'void'");
  const rows=await client.query(
   "SELECT i.id,i.invoice_number,i.invoice_date,i.currency,i.status,i.total_amount::text,COALESCE((SELECT json_agg(json_build_object('id',il.id,'purchaseOrderLineId',il.purchase_order_line_id,'description',il.description,'quantity',il.quantity::text,'unitPrice',il.unit_price::text,'taxAmount',il.tax_amount::text,'reservedCreditQuantity',COALESCE((SELECT SUM(cnl.quantity) FROM credit_note_lines cnl JOIN credit_notes cn ON cn.tenant_id=cnl.tenant_id AND cn.id=cnl.credit_note_id WHERE cnl.tenant_id=il.tenant_id AND cnl.invoice_line_id=il.id AND cn.status IN ('draft','posted')),0)::text) ORDER BY il.id) FROM invoice_lines il WHERE il.tenant_id=i.tenant_id AND il.invoice_id=i.id),'[]'::json) AS lines FROM invoices i WHERE i.tenant_id=$1 AND i.status<>'void' ORDER BY i.invoice_date DESC,i.created_at DESC LIMIT $2 OFFSET $3",
   [req.auth.tenantId,limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));

router.get("/invoices",requirePermission("spend.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async client=>{
  const count=await client.query("SELECT count(*)::int AS total FROM invoices WHERE tenant_id=$1 AND status<>'void'",[req.auth.tenantId]);
  const rows=await client.query(
   "SELECT i.id,i.invoice_number,i.invoice_date,i.currency,i.status,i.total_amount::text,COALESCE((SELECT json_agg(json_build_object('id',il.id,'purchaseOrderLineId',il.purchase_order_line_id,'description',il.description,'quantity',il.quantity::text,'unitPrice',il.unit_price::text,'taxAmount',il.tax_amount::text,'reservedCreditQuantity',COALESCE((SELECT SUM(cnl.quantity) FROM credit_note_lines cnl JOIN credit_notes cn ON cn.tenant_id=cnl.tenant_id AND cn.id=cnl.credit_note_id WHERE cnl.tenant_id=il.tenant_id AND cnl.invoice_line_id=il.id AND cn.status IN ('draft','posted')),0)::text) ORDER BY il.id) FROM invoice_lines il WHERE il.tenant_id=i.tenant_id AND il.invoice_id=i.id),'[]'::json) AS lines FROM invoices i WHERE i.tenant_id=$1 AND i.status<>'void' ORDER BY i.invoice_date DESC,i.created_at DESC LIMIT $2 OFFSET $3",
   [req.auth.tenantId,limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));

router.get("/",requirePermission("spend.read"),asyncRoute(async(req,res)=>{
 const {limit,offset,page}=pagination(req.query);
 const result=await withTenant(req.auth.tenantId,async client=>{
  const count=await client.query("SELECT count(*)::int AS total FROM credit_notes");
  const rows=await client.query(
   "SELECT c.id,c.invoice_id,i.invoice_number,c.credit_number,c.credit_date,c.currency,c.subtotal::text,c.tax_total::text,c.total_amount::text,c.status,c.reason,c.created_at,c.posted_at,(SELECT count(*)::int FROM credit_note_lines l WHERE l.tenant_id=c.tenant_id AND l.credit_note_id=c.id) AS line_count FROM credit_notes c JOIN invoices i ON i.tenant_id=c.tenant_id AND i.id=c.invoice_id ORDER BY c.created_at DESC LIMIT $1 OFFSET $2",
   [limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
 },req.auth.userId);
 ok(res,{...result,page,limit,pages:Math.ceil(result.total/limit)});
}));

router.post("/",requirePermission("spend.write"),asyncRoute(async(req,res)=>{
 const parsed=schema.safeParse(req.body);
 if(!parsed.success)throw badRequest("Credit note validation failed",parsed.error.flatten());
 const body=parsed.data;
 const subtotal=lineSubtotal(body.lines);
 const tax=sum(body.lines.map(line=>D(line.taxAmount)));
 const total=subtotal.plus(tax);
 if(subtotal.minus(body.subtotal).abs().gt("0.01"))throw badRequest("Credit note subtotal does not equal its lines");
 if(tax.minus(body.taxTotal).abs().gt("0.01"))throw badRequest("Credit note tax total does not equal its line tax amounts");
 if(total.minus(body.totalAmount).abs().gt("0.01"))throw badRequest("Credit note total does not equal subtotal plus tax");
 const result=await withTenant(req.auth.tenantId,async client=>{
  const invoiceResult=await client.query("SELECT id,vendor_id,purchase_order_id,currency,status,invoice_date FROM invoices WHERE tenant_id=$1 AND id=$2 FOR UPDATE",[req.auth.tenantId,body.invoiceId]);
  if(!invoiceResult.rowCount)throw notFound("Invoice not found");
  const invoice=invoiceResult.rows[0];
  if(invoice.status==="void")throw conflict("A void invoice cannot receive a credit note");
  if(invoice.currency!==body.currency)throw badRequest("Credit note currency must match the original invoice");
  if(body.creditDate<String(invoice.invoice_date).slice(0,10))throw badRequest("Credit note date cannot precede the invoice date");
  const lineIds=body.lines.map(line=>line.invoiceLineId);
  const originals=await getOriginalLines(client,req.auth.tenantId,body.invoiceId,lineIds,["draft","posted"]);
  if(originals.size!==lineIds.length)throw badRequest("Every credit line must reference a line on the selected invoice");
  for(const line of body.lines){
   const original=originals.get(line.invoiceLineId);
   const remaining=D(original.invoiced_quantity).minus(original.credited_quantity);
   const requested=D(line.quantity);
   if(requested.gt(remaining))throw conflict("Credit quantity exceeds the remaining uncredited invoice quantity",{invoiceLineId:line.invoiceLineId,remainingQuantity:remaining.toFixed(4)});
   if(D(line.unitPrice).minus(original.invoice_unit_price).abs().gt("0.0001"))throw badRequest("Credit line unit price must match the original invoice line");
   const expectedTax=D(original.invoice_tax_amount).times(requested).div(original.invoiced_quantity).toDecimalPlaces(2,Decimal.ROUND_HALF_UP);
   if(expectedTax.minus(line.taxAmount).abs().gt("0.01"))throw badRequest("Credit line tax must be proportional to the original invoice line");
  }
  const normalized=body.creditNumber.trim().toLowerCase().replace(/\s+/g,"");
  const inserted=await client.query(
   "INSERT INTO credit_notes(tenant_id,invoice_id,vendor_id,purchase_order_id,credit_number,normalized_credit_number,credit_date,currency,subtotal,tax_total,total_amount,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT DO NOTHING RETURNING id,invoice_id,credit_number,credit_date,currency,subtotal::text,tax_total::text,total_amount::text,reason,status,created_at",
   [req.auth.tenantId,body.invoiceId,invoice.vendor_id,invoice.purchase_order_id,body.creditNumber,normalized,body.creditDate,body.currency,fixed(subtotal),fixed(tax),fixed(total),body.reason,req.auth.userId]);
  if(!inserted.rowCount)throw conflict("Credit note number already exists for this invoice");
  for(const line of body.lines){
   await client.query(
    "INSERT INTO credit_note_lines(tenant_id,credit_note_id,invoice_line_id,purchase_order_line_id,description,quantity,unit_price,tax_amount) SELECT $1,$2,il.id,il.purchase_order_line_id,$4,$5,$6,$7 FROM invoice_lines il WHERE il.tenant_id=$1 AND il.invoice_id=$3 AND il.id=$8",
    [req.auth.tenantId,inserted.rows[0].id,body.invoiceId,line.description,line.quantity,line.unitPrice,line.taxAmount,line.invoiceLineId]);
  }
  await writeAudit(client,{tenantId:req.auth.tenantId,actorId:req.auth.userId,action:"credit_note.created",resourceType:"credit_note",resourceId:inserted.rows[0].id,requestId:req.requestId,metadata:{invoiceId:body.invoiceId,lineCount:body.lines.length,totalAmount:fixed(total),status:"draft"}});
  return inserted.rows[0];
 },req.auth.userId).catch(error=>{
   if(error.code==="23505")throw conflict("Credit note number already exists for this invoice");
   throw error;
 });
 ok(res,result,201);
}));

router.get("/:creditNoteId",requirePermission("spend.read"),asyncRoute(async(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.creditNoteId);
 if(!id.success)throw badRequest("Invalid credit note ID");
 const result=await withTenant(req.auth.tenantId,async client=>{
  const note=await client.query("SELECT c.*,i.invoice_number FROM credit_notes c JOIN invoices i ON i.tenant_id=c.tenant_id AND i.id=c.invoice_id WHERE c.tenant_id=$1 AND c.id=$2",[req.auth.tenantId,id.data]);
  if(!note.rowCount)throw notFound("Credit note not found");
  const lines=await client.query("SELECT id,invoice_line_id,purchase_order_line_id,description,quantity::text,unit_price::text,tax_amount::text FROM credit_note_lines WHERE tenant_id=$1 AND credit_note_id=$2 ORDER BY id",[req.auth.tenantId,id.data]);
  return {...note.rows[0],lines:lines.rows};
 },req.auth.userId);
 ok(res,result);
}));

router.post("/:creditNoteId/post",requirePermission("spend.write"),asyncRoute(async(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.creditNoteId);
 if(!id.success)throw badRequest("Invalid credit note ID");
 const result=await withTenant(req.auth.tenantId,async client=>{
  const noteResult=await client.query("SELECT * FROM credit_notes WHERE tenant_id=$1 AND id=$2 FOR UPDATE",[req.auth.tenantId,id.data]);
  if(!noteResult.rowCount)throw notFound("Credit note not found");
  const note=noteResult.rows[0];
  if(note.status!=="draft")throw conflict("Only draft credit notes can be posted");
  const invoice=await client.query("SELECT id,status FROM invoices WHERE tenant_id=$1 AND id=$2 FOR UPDATE",[req.auth.tenantId,note.invoice_id]);
  if(!invoice.rowCount||invoice.rows[0].status==="void")throw conflict("Original invoice is unavailable for posting");
  const lineResult=await client.query("SELECT invoice_line_id,quantity::text,unit_price::text,tax_amount::text FROM credit_note_lines WHERE tenant_id=$1 AND credit_note_id=$2 ORDER BY id",[req.auth.tenantId,id.data]);
  const lineIds=lineResult.rows.map(line=>line.invoice_line_id);
  const originals=await getOriginalLines(client,req.auth.tenantId,note.invoice_id,lineIds,["posted"],id.data);
  for(const line of lineResult.rows){
   const original=originals.get(line.invoice_line_id);
   if(!original)throw notFound("Original invoice line not found");
   const remaining=D(original.invoiced_quantity).minus(original.credited_quantity);
   if(D(line.quantity).gt(remaining))throw conflict("Posted credits already consume this invoice line quantity",{invoiceLineId:line.invoice_line_id,remainingQuantity:remaining.toFixed(4)});
   if(D(line.unit_price).minus(original.invoice_unit_price).abs().gt("0.0001"))throw badRequest("Credit line unit price no longer matches the original invoice line");
   const expectedTax=D(original.invoice_tax_amount).times(line.quantity).div(original.invoiced_quantity).toDecimalPlaces(2,Decimal.ROUND_HALF_UP);
   if(expectedTax.minus(line.tax_amount).abs().gt("0.01"))throw badRequest("Credit line tax no longer matches the original invoice allocation");
  }
  const updated=await client.query("UPDATE credit_notes SET status='posted',posted_by=$3,posted_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,invoice_id,credit_number,credit_date,currency,subtotal::text,tax_total::text,total_amount::text,status,posted_by,posted_at",[req.auth.tenantId,id.data,req.auth.userId]);
  await writeAudit(client,{tenantId:req.auth.tenantId,actorId:req.auth.userId,action:"credit_note.posted",resourceType:"credit_note",resourceId:id.data,requestId:req.requestId,metadata:{invoiceId:note.invoice_id,totalAmount:note.total_amount}});
  return updated.rows[0];
 },req.auth.userId);
 ok(res,result);
}));

router.post("/:creditNoteId/void",requirePermission("spend.write"),asyncRoute(async(req,res)=>{
 const id=z.string().uuid().safeParse(req.params.creditNoteId);
 if(!id.success)throw badRequest("Invalid credit note ID");
 const result=await withTenant(req.auth.tenantId,async client=>{
  const updated=await client.query("UPDATE credit_notes SET status='void' WHERE tenant_id=$1 AND id=$2 AND status='draft' RETURNING id,invoice_id,credit_number,status",[req.auth.tenantId,id.data]);
  if(!updated.rowCount)throw notFound("Draft credit note not found");
  await writeAudit(client,{tenantId:req.auth.tenantId,actorId:req.auth.userId,action:"credit_note.voided",resourceType:"credit_note",resourceId:id.data,requestId:req.requestId});
  return updated.rows[0];
 },req.auth.userId);
 ok(res,result);
}));
export default router;
