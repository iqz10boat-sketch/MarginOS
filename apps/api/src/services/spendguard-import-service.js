import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import { writeAudit } from "../lib/audit.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";

const sha256=value=>createHash("sha256").update(value,"utf8").digest("hex");
function canonicalize(value){
  if(Array.isArray(value))return value.map(canonicalize);
  if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalize(value[key])]));
  return value;
}
const payloadHash=value=>sha256(JSON.stringify(canonicalize(value)));

async function existingMapping(client,{tenantId,entityType,sourceSystem,sourceRecordId,bodyHash}) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[[tenantId,entityType,sourceSystem,sourceRecordId].join(":")]);
  const found=await client.query(
    "SELECT target_record_id,payload_hash FROM spend_source_records WHERE tenant_id=$1 AND entity_type=$2 AND source_system=$3 AND source_record_id=$4 FOR UPDATE",
    [tenantId,entityType,sourceSystem,sourceRecordId]
  );
  if(!found.rowCount)return null;
  if(found.rows[0].payload_hash!==bodyHash)throw conflict("Source record identifier was reused with a different payload");
  return found.rows[0].target_record_id;
}
async function saveMapping(client,{tenantId,actorId,entityType,sourceSystem,sourceRecordId,bodyHash,targetId}) {
  await client.query(
    "INSERT INTO spend_source_records(tenant_id,entity_type,source_system,source_record_id,payload_hash,target_record_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [tenantId,entityType,sourceSystem,sourceRecordId,bodyHash,targetId,actorId]
  );
}
async function resolveSource(client,{tenantId,entityType,sourceSystem,sourceRecordId}) {
  const found=await client.query(
    "SELECT target_record_id FROM spend_source_records WHERE tenant_id=$1 AND entity_type=$2 AND source_system=$3 AND source_record_id=$4",
    [tenantId,entityType,sourceSystem,sourceRecordId]
  );
  if(!found.rowCount)throw conflict("Missing imported "+entityType+" source reference: "+sourceSystem+"/"+sourceRecordId);
  return found.rows[0].target_record_id;
}
async function writeSourceAudit(client,{tenantId,actorId,requestId,action,resourceType,resourceId,sourceSystem,sourceRecordId}) {
  await writeAudit(client,{tenantId,actorId,requestId,action,resourceType,resourceId,metadata:{source:"data_import",sourceSystem,sourceRecordId}});
}

export async function importSpendVendor(client,{tenantId,actorId,requestId,body}) {
  const hash=payloadHash(body),mapping={tenantId,entityType:"vendor",sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,bodyHash:hash};
  const existing=await existingMapping(client,mapping);
  if(existing)return {id:existing,duplicate:true};
  const taxId=body.taxId||null;
  if(taxId){
    const tax=await client.query("SELECT id FROM vendors WHERE tenant_id=$1 AND lower(tax_id)=lower($2)",[tenantId,taxId]);
    if(tax.rowCount)throw conflict("Vendor tax identifier already exists in this workspace; resolve the vendor mapping before importing this source record");
  }
  const inserted=await client.query(
    "INSERT INTO vendors(tenant_id,name,tax_id,default_currency,email,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
    [tenantId,body.name,taxId,body.defaultCurrency,body.email||null,actorId]
  );
  const targetId=inserted.rows[0].id;
  await saveMapping(client,{...mapping,actorId,targetId});
  await writeSourceAudit(client,{tenantId,actorId,requestId,action:"vendor.imported",resourceType:"vendor",resourceId:targetId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId});
  return {id:targetId,duplicate:false};
}
export async function importSpendPurchaseOrder(client,{tenantId,actorId,requestId,body}) {
  const hash=payloadHash(body),mapping={tenantId,entityType:"purchase_order",sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,bodyHash:hash};
  const existing=await existingMapping(client,mapping);
  if(existing)return {id:existing,duplicate:true};
  const vendorId=await resolveSource(client,{tenantId,entityType:"vendor",sourceSystem:body.sourceSystem,sourceRecordId:body.vendorSourceRecordId});
  const vendor=await client.query("SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2 AND status='active'",[tenantId,vendorId]);
  if(!vendor.rowCount)throw conflict("The imported vendor is not active");
  const po=await client.query(
    "INSERT INTO purchase_orders(tenant_id,vendor_id,po_number,order_date,currency,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
    [tenantId,vendorId,body.poNumber,body.orderDate,body.currency,actorId]
  );
  for(const line of body.lines){
    await client.query(
      "INSERT INTO purchase_order_lines(tenant_id,purchase_order_id,source_line_id,description,ordered_quantity,unit_price) VALUES($1,$2,$3,$4,$5,$6)",
      [tenantId,po.rows[0].id,line.lineId,line.description,line.quantity,line.unitPrice]
    );
  }
  const targetId=po.rows[0].id;
  await saveMapping(client,{...mapping,actorId,targetId});
  await writeSourceAudit(client,{tenantId,actorId,requestId,action:"purchase_order.imported",resourceType:"purchase_order",resourceId:targetId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId});
  return {id:targetId,duplicate:false};
}
export async function importSpendGoodsReceipt(client,{tenantId,actorId,requestId,body}) {
  const hash=payloadHash(body),mapping={tenantId,entityType:"goods_receipt",sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,bodyHash:hash};
  const existing=await existingMapping(client,mapping);
  if(existing)return {id:existing,duplicate:true};
  const purchaseOrderId=await resolveSource(client,{tenantId,entityType:"purchase_order",sourceSystem:body.sourceSystem,sourceRecordId:body.purchaseOrderSourceRecordId});
  const po=await client.query("SELECT id FROM purchase_orders WHERE tenant_id=$1 AND id=$2",[tenantId,purchaseOrderId]);
  if(!po.rowCount)throw notFound("Imported purchase order not found");
  const receipt=await client.query(
    "INSERT INTO goods_receipts(tenant_id,purchase_order_id,receipt_number,received_at,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id",
    [tenantId,purchaseOrderId,body.receiptNumber,body.receivedAt,actorId]
  );
  for(const line of body.lines){
    const poLine=await client.query("SELECT id FROM purchase_order_lines WHERE tenant_id=$1 AND purchase_order_id=$2 AND source_line_id=$3",[tenantId,purchaseOrderId,line.sourceLineId]);
    if(!poLine.rowCount)throw conflict("Goods receipt references an unknown PO source line: "+line.sourceLineId);
    if(new Decimal(line.acceptedQuantity).lt(0)||new Decimal(line.rejectedQuantity).lt(0))throw badRequest("Receipt quantities cannot be negative");
    await client.query(
      "INSERT INTO goods_receipt_lines(tenant_id,goods_receipt_id,purchase_order_id,purchase_order_line_id,accepted_quantity,rejected_quantity) VALUES($1,$2,$3,$4,$5,$6)",
      [tenantId,receipt.rows[0].id,purchaseOrderId,poLine.rows[0].id,line.acceptedQuantity,line.rejectedQuantity]
    );
  }
  const targetId=receipt.rows[0].id;
  await saveMapping(client,{...mapping,actorId,targetId});
  await writeSourceAudit(client,{tenantId,actorId,requestId,action:"goods_receipt.imported",resourceType:"goods_receipt",resourceId:targetId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId});
  return {id:targetId,duplicate:false};
}
export async function importSpendInvoice(client,{tenantId,actorId,requestId,body}) {
  const hash=payloadHash(body),mapping={tenantId,entityType:"invoice",sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId,bodyHash:hash};
  const existing=await existingMapping(client,mapping);
  if(existing)return {id:existing,duplicate:true};
  const vendorId=await resolveSource(client,{tenantId,entityType:"vendor",sourceSystem:body.sourceSystem,sourceRecordId:body.vendorSourceRecordId});
  const purchaseOrderId=await resolveSource(client,{tenantId,entityType:"purchase_order",sourceSystem:body.sourceSystem,sourceRecordId:body.purchaseOrderSourceRecordId});
  const po=await client.query("SELECT vendor_id,currency FROM purchase_orders WHERE tenant_id=$1 AND id=$2",[tenantId,purchaseOrderId]);
  if(!po.rowCount)throw notFound("Imported purchase order not found");
  if(po.rows[0].vendor_id!==vendorId)throw conflict("Imported invoice vendor does not match the selected purchase order vendor");
  if(po.rows[0].currency!==body.currency)throw conflict("Imported invoice currency does not match the purchase order currency");
  const resolvedLines=[];
  for(const line of body.lines){
    const poLine=await client.query("SELECT id FROM purchase_order_lines WHERE tenant_id=$1 AND purchase_order_id=$2 AND source_line_id=$3",[tenantId,purchaseOrderId,line.sourceLineId]);
    if(!poLine.rowCount)throw conflict("Invoice references an unknown PO source line: "+line.sourceLineId);
    resolvedLines.push({...line,purchaseOrderLineId:poLine.rows[0].id});
  }
  const subtotal=resolvedLines.reduce((sum,line)=>sum.plus(new Decimal(line.quantity).times(new Decimal(line.unitPrice))),new Decimal(0));
  const taxes=resolvedLines.reduce((sum,line)=>sum.plus(line.taxAmount),new Decimal(0));
  if(subtotal.minus(body.subtotal).abs().gt("0.01")||taxes.minus(body.taxTotal).abs().gt("0.01"))throw badRequest("Invoice totals do not match the supplied invoice lines");
  if(subtotal.plus(taxes).plus(body.additionalCharges).minus(body.totalAmount).abs().gt("0.01"))throw badRequest("Invoice total does not equal subtotal, tax and additional charges");
  const normalized=body.invoiceNumber.trim().toLowerCase().replace(/\s+/g,"");
  const inserted=await client.query(
    `INSERT INTO invoices(tenant_id,vendor_id,purchase_order_id,invoice_number,normalized_invoice_number,invoice_date,currency,subtotal,tax_total,additional_charges,total_amount,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [tenantId,vendorId,purchaseOrderId,body.invoiceNumber,normalized,body.invoiceDate,body.currency,body.subtotal,body.taxTotal,body.additionalCharges,body.totalAmount,actorId]
  );
  for(const line of resolvedLines){
    await client.query(
      "INSERT INTO invoice_lines(tenant_id,invoice_id,purchase_order_id,purchase_order_line_id,description,quantity,unit_price,tax_amount) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [tenantId,inserted.rows[0].id,purchaseOrderId,line.purchaseOrderLineId,line.description,line.quantity,line.unitPrice,line.taxAmount]
    );
  }
  const targetId=inserted.rows[0].id;
  await saveMapping(client,{...mapping,actorId,targetId});
  await writeSourceAudit(client,{tenantId,actorId,requestId,action:"invoice.imported",resourceType:"invoice",resourceId:targetId,sourceSystem:body.sourceSystem,sourceRecordId:body.sourceRecordId});
  return {id:targetId,duplicate:false};
}
