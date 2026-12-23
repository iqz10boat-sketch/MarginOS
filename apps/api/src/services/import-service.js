import { writeAudit } from "../lib/audit.js";
import { badRequest, conflict, notFound } from "../lib/errors.js";
import { parseAndValidateImport, sha256 } from "./import-engine.js";
import { createCostActivity, createCostRecord } from "./cost-service.js";
import { createSpend } from "./growth-service.js";
import { ingestOperationalEvent } from "./opsradar-service.js";

export async function createImportBatch(client,{tenantId,actorId,requestId,body}) {
  const parsed=parseAndValidateImport(body.dataset,body.csv);
  const checksum=sha256(body.dataset+"\n"+body.csv);
  const existing=await client.query(
    "SELECT id,status FROM import_batches WHERE tenant_id=$1 AND dataset=$2 AND content_sha256=$3",
    [tenantId,body.dataset,checksum]
  );
  if(existing.rowCount)throw conflict("This exact file has already been staged in this workspace",{batchId:existing.rows[0].id,status:existing.rows[0].status});
  const fileName=String(body.fileName||"upload.csv").replace(/[\\/]/g,"_").slice(0,180)||"upload.csv";
  const status=parsed.invalidRowCount===0?"validated":"rejected";
  const inserted=await client.query(
    `INSERT INTO import_batches
      (tenant_id,dataset,file_name,content_sha256,status,row_count,valid_row_count,invalid_row_count,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (tenant_id,dataset,content_sha256) DO NOTHING
     RETURNING id,created_at`,
    [tenantId,body.dataset,fileName,checksum,status,parsed.rowCount,parsed.validRowCount,parsed.invalidRowCount,actorId]
  );
  if(!inserted.rowCount)throw conflict("This exact file has already been staged in this workspace");
  const batchId=inserted.rows[0].id;
  for(const row of parsed.rows) {
    await client.query(
      `INSERT INTO import_batch_rows
        (tenant_id,batch_id,row_number,raw_row,normalized_row,validation_errors,status)
       VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7)`,
      [tenantId,batchId,row.rowNumber,JSON.stringify(row.rawRow),row.normalizedRow?JSON.stringify(row.normalizedRow):null,
       JSON.stringify(row.validationErrors),row.status]
    );
  }
  await writeAudit(client,{tenantId,actorId,action:"import_batch.staged",resourceType:"import_batch",resourceId:batchId,requestId,
    metadata:{dataset:body.dataset,rowCount:parsed.rowCount,validRowCount:parsed.validRowCount,invalidRowCount:parsed.invalidRowCount,status}});
  return {id:batchId,dataset:body.dataset,fileName,status,...parsed,createdAt:inserted.rows[0].created_at};
}

export async function listImportBatches(client,{limit,offset}) {
  const count=await client.query("SELECT count(*)::int AS total FROM import_batches");
  const rows=await client.query(
    `SELECT id,dataset,file_name,status,row_count,valid_row_count,invalid_row_count,
            imported_row_count,duplicate_row_count,created_at,committed_at
     FROM import_batches ORDER BY created_at DESC LIMIT $1 OFFSET $2`,[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
}

export async function getImportBatch(client,{tenantId,batchId}) {
  const batch=await client.query(
    "SELECT * FROM import_batches WHERE tenant_id=$1 AND id=$2",[tenantId,batchId]);
  if(!batch.rowCount)throw notFound("Import batch not found");
  const rows=await client.query(
    `SELECT id,row_number,raw_row,normalized_row,validation_errors,status,result_resource_id
     FROM import_batch_rows WHERE tenant_id=$1 AND batch_id=$2 ORDER BY row_number`,
    [tenantId,batchId]);
  return {...batch.rows[0],rows:rows.rows};
}

export async function commitImportBatch(client,{tenantId,actorId,requestId,batchId}) {
  const batchResult=await client.query(
    "SELECT * FROM import_batches WHERE tenant_id=$1 AND id=$2 FOR UPDATE",[tenantId,batchId]);
  if(!batchResult.rowCount)throw notFound("Import batch not found");
  const batch=batchResult.rows[0];
  if(batch.status!=="validated"||batch.invalid_row_count!==0)throw conflict("Only fully validated import batches can be committed");
  const rows=await client.query(
    "SELECT id,row_number,normalized_row FROM import_batch_rows WHERE tenant_id=$1 AND batch_id=$2 ORDER BY row_number FOR UPDATE",
    [tenantId,batchId]);
  let imported=0,duplicates=0;
  for(const row of rows.rows) {
    const body=row.normalized_row;
    let result;
    if(batch.dataset==="cost.activities") result=await createCostActivity(client,{tenantId,actorId,requestId,body});
    else if(batch.dataset==="cost.records") result=await createCostRecord(client,{tenantId,actorId,requestId,body});
    else if(batch.dataset==="growth.spend") result=await createSpend(client,{tenantId,actorId,requestId,body});
    else if(batch.dataset==="ops.events") result=await ingestOperationalEvent(client,{tenantId,actorId,requestId,event:body});
    else throw badRequest("Unsupported import dataset");
    const duplicate=Boolean(result.duplicate);
    if(duplicate)duplicates++;else imported++;
    const resourceId=result.activity?.id??result.record?.id??result.event?.id??result.id??null;
    await client.query(
      "UPDATE import_batch_rows SET status=$3,result_resource_id=$4 WHERE tenant_id=$1 AND id=$2",
      [tenantId,row.id,duplicate?"duplicate":"committed",resourceId]
    );
  }
  await client.query(
    `UPDATE import_batches SET status='committed',imported_row_count=$3,duplicate_row_count=$4,
       committed_by=$5,committed_at=now() WHERE tenant_id=$1 AND id=$2`,
    [tenantId,batchId,imported,duplicates,actorId]);
  await writeAudit(client,{tenantId,actorId,action:"import_batch.committed",resourceType:"import_batch",resourceId:batchId,requestId,
    metadata:{dataset:batch.dataset,rowCount:rows.rowCount,importedRowCount:imported,duplicateRowCount:duplicates}});
  return {batchId,status:"committed",rowCount:rows.rowCount,importedRowCount:imported,duplicateRowCount:duplicates};
}
