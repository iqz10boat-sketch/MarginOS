import { createHash } from "node:crypto";
import { writeAudit } from "../lib/audit.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { createCostActivity, createCostRecord } from "./cost-service.js";
import { createSpend } from "./growth-service.js";
import { ingestOperationalEvent } from "./opsradar-service.js";
import { importSpendVendor,importSpendPurchaseOrder,importSpendGoodsReceipt,importSpendInvoice } from "./spendguard-import-service.js";
import { IMPORT_TEMPLATES, validateImportCsv } from "./import-engine.js";
const sha256 = value => createHash("sha256").update(value, "utf8").digest("hex");
function publicBatch(row) {
  return { id:row.id,sourceType:row.source_type,fileName:row.file_name,contentHash:row.content_hash,
    headerFields:row.header_fields,status:row.status,rowCount:row.row_count,validRowCount:row.valid_row_count,
    invalidRowCount:row.invalid_row_count,committedRowCount:row.committed_row_count,
    duplicateRowCount:row.duplicate_row_count,createdAt:row.created_at,committedAt:row.committed_at };
}
async function selectBatch(client,tenantId,batchId,withRows=false) {
  const found=await client.query(`SELECT id,source_type,file_name,content_hash,header_fields,status,row_count,
    valid_row_count,invalid_row_count,committed_row_count,duplicate_row_count,created_by,created_at,committed_at
    FROM import_batches WHERE tenant_id=$1 AND id=$2`,[tenantId,batchId]);
  if(!found.rowCount)return null;
  const batch=publicBatch(found.rows[0]);
  if(!withRows)return batch;
  const rows=await client.query(`SELECT id,row_number,raw_data AS "rawData",normalized_data AS "normalizedData",
    status,errors,target_record_id AS "targetRecordId",created_at AS "createdAt"
    FROM import_batch_rows WHERE tenant_id=$1 AND batch_id=$2 ORDER BY row_number`,[tenantId,batchId]);
  return {...batch,rows:rows.rows};
}
export async function listImportBatches(client,{tenantId,limit=50,offset=0,sourceTypes=[]}) {
  if(!sourceTypes.length)return {items:[],total:0};
  const count=await client.query("SELECT count(*)::int AS total FROM import_batches WHERE tenant_id=$1 AND source_type=ANY($2::varchar[])",[tenantId,sourceTypes]);
  const result=await client.query(`SELECT id,source_type,file_name,content_hash,header_fields,status,row_count,
    valid_row_count,invalid_row_count,committed_row_count,duplicate_row_count,created_at,committed_at
    FROM import_batches WHERE tenant_id=$1 AND source_type=ANY($2::varchar[])
    ORDER BY created_at DESC LIMIT $3 OFFSET $4`,[tenantId,sourceTypes,limit,offset]);
  return {items:result.rows.map(publicBatch),total:count.rows[0].total};
}
export async function getImportBatch(client,{tenantId,batchId}) {
  const batch=await selectBatch(client,tenantId,batchId,true);
  if(!batch)throw notFound("Import batch not found");
  return batch;
}
export async function stageImportBatch(client,{tenantId,actorId,requestId,sourceType,fileName,csvText}) {
  if(!IMPORT_TEMPLATES[sourceType])throw badRequest("Unsupported import source type");
  const validation=validateImportCsv(sourceType,csvText);
  const contentHash=sha256(sourceType+"\n"+csvText);
  const existing=await client.query("SELECT id FROM import_batches WHERE tenant_id=$1 AND source_type=$2 AND content_hash=$3",[tenantId,sourceType,contentHash]);
  if(existing.rowCount) {
    const batch=await selectBatch(client,tenantId,existing.rows[0].id,true);
    return {...batch,duplicateUpload:true};
  }
  const inserted=await client.query(`INSERT INTO import_batches
    (tenant_id,source_type,file_name,content_hash,header_fields,status,row_count,valid_row_count,invalid_row_count,created_by)
    VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10)
    ON CONFLICT(tenant_id,source_type,content_hash) DO NOTHING RETURNING id`,
    [tenantId,sourceType,fileName,contentHash,JSON.stringify(validation.headers),validation.status,
      validation.rowCount,validation.validRowCount,validation.invalidRowCount,actorId]);
  let batchId=inserted.rows[0]?.id;
  if(!batchId) {
    const raced=await client.query("SELECT id FROM import_batches WHERE tenant_id=$1 AND source_type=$2 AND content_hash=$3",[tenantId,sourceType,contentHash]);
    if(!raced.rowCount)throw conflict("The same file is being staged concurrently; retry the upload");
    batchId=raced.rows[0].id;
  } else {
    for(const row of validation.rows)await client.query(`INSERT INTO import_batch_rows
      (tenant_id,batch_id,row_number,raw_data,normalized_data,status,errors)
      VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7::jsonb)`,
      [tenantId,batchId,row.rowNumber,JSON.stringify(row.raw),row.normalized?JSON.stringify(row.normalized):null,row.status,JSON.stringify(row.errors)]);
    await writeAudit(client,{tenantId,actorId,requestId,action:"import.batch_staged",
      resourceType:"import_batch",resourceId:batchId,
      metadata:{sourceType,rowCount:validation.rowCount,validRowCount:validation.validRowCount,
        invalidRowCount:validation.invalidRowCount,status:validation.status,contentHash}});
  }
  return {...await selectBatch(client,tenantId,batchId,true),duplicateUpload:!inserted.rowCount};
}
export async function commitImportBatch(client,{tenantId,actorId,requestId,batchId}) {
  const locked=await client.query(`SELECT id,source_type,status,row_count,valid_row_count,invalid_row_count,
    committed_row_count,duplicate_row_count FROM import_batches
    WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[tenantId,batchId]);
  if(!locked.rowCount)throw notFound("Import batch not found");
  const batch=locked.rows[0];
  if(batch.status==="committed")return {id:batch.id,sourceType:batch.source_type,status:"committed",
    rowCount:batch.row_count,committedRowCount:batch.committed_row_count,
    duplicateRowCount:batch.duplicate_row_count,alreadyCommitted:true};
  if(batch.status!=="ready"||batch.invalid_row_count!==0)
    throw conflict("This batch has validation errors. Correct the source file and stage a new batch before committing.");
  const rows=await client.query(`SELECT id,row_number,normalized_data FROM import_batch_rows
    WHERE tenant_id=$1 AND batch_id=$2 AND status='valid' ORDER BY row_number FOR UPDATE`,[tenantId,batchId]);
  if(rows.rowCount!==batch.row_count)throw conflict("The staged row count changed. This batch cannot be committed.");
  let committedRowCount=0,duplicateRowCount=0;
  for(const row of rows.rows) {
    const body=row.normalized_data;
    let target,duplicate=false,result;
    switch(batch.source_type) {
      case "ops_event": {
        const result=await ingestOperationalEvent(client,{tenantId,actorId,requestId,event:body});
        target=result.event.id;duplicate=result.duplicate;break;
      }
      case "cost_activity": {
        const result=await createCostActivity(client,{tenantId,actorId,requestId,body});
        target=result.activity.id;duplicate=result.duplicate;break;
      }
      case "cost_record": {
        const result=await createCostRecord(client,{tenantId,actorId,requestId,body});
        target=result.record.id;duplicate=result.duplicate;break;
      }
      case "growth_spend": {
        const result=await createSpend(client,{tenantId,actorId,requestId,body});
        target=result.record.id;duplicate=result.duplicate;break;
      }
      case "spend_vendor": result=await importSpendVendor(client,{tenantId,actorId,requestId,body}); break;
      case "spend_purchase_order": result=await importSpendPurchaseOrder(client,{tenantId,actorId,requestId,body}); break;
      case "spend_goods_receipt": result=await importSpendGoodsReceipt(client,{tenantId,actorId,requestId,body}); break;
      case "spend_invoice": result=await importSpendInvoice(client,{tenantId,actorId,requestId,body}); break;
      default:throw badRequest("Unsupported import source type");
    }
    if(result){target=result.event?.id??result.activity?.id??result.record?.id??result.id;duplicate=Boolean(result.duplicate);}
    if(!target)throw conflict("The import service did not return a target record identifier");
    await client.query("UPDATE import_batch_rows SET status='committed',target_record_id=$3 WHERE tenant_id=$1 AND id=$2",[tenantId,row.id,target]);
    committedRowCount++;
    if(duplicate)duplicateRowCount++;
  }
  await client.query(`UPDATE import_batches SET status='committed',committed_row_count=$3,
    duplicate_row_count=$4,committed_at=now() WHERE tenant_id=$1 AND id=$2`,
    [tenantId,batchId,committedRowCount,duplicateRowCount]);
  await writeAudit(client,{tenantId,actorId,requestId,action:"import.batch_committed",
    resourceType:"import_batch",resourceId:batchId,
    metadata:{sourceType:batch.source_type,rowCount:batch.row_count,committedRowCount,duplicateRowCount}});
  return {id:batchId,sourceType:batch.source_type,status:"committed",rowCount:batch.row_count,
    committedRowCount,duplicateRowCount,alreadyCommitted:false};
}
