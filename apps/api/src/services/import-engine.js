import { createHash } from "node:crypto";
import { z } from "zod";
import { badRequest } from "../lib/errors.js";

const activityTypes = ["delivery","pickup","repair","service_visit","vehicle_trip","fulfilled_order"];
const eventTypes = ["TASK_FAILED","DELIVERY_FAILED","PICKUP_FAILED","SERVICE_FAILED","SLA_BREACHED","TASK_DELAYED","TASK_COMPLETED","TASK_DISPATCHED","VEHICLE_IDLE","OUT_OF_STOCK","TASK_CANCELLED"];
const entityTypes = ["order","delivery_task","pickup_task","service_task","vehicle","trip","vendor","warehouse","worker","customer"];
const date = z.string().date();
const money = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const currency = z.string().regex(/^[A-Z]{3}$/);

const schemas = {
  "cost.activities": {
    headers: ["sourceSystem","sourceRecordId","activityType","status","activityTimestamp","completedAt","city","warehouse","productCategory","vendorId"],
    required: ["sourceSystem","sourceRecordId","activityType","status","activityTimestamp"],
    schema: z.object({
      sourceSystem:z.string().trim().min(1).max(80),sourceRecordId:z.string().trim().min(1).max(160),
      activityType:z.enum(activityTypes),status:z.enum(["completed","failed","cancelled","in_progress"]),
      activityTimestamp:z.string().datetime({offset:true}),completedAt:z.string().datetime({offset:true}).nullable().optional(),
      city:z.string().trim().max(120).nullable().optional(),warehouse:z.string().trim().max(120).nullable().optional(),
      productCategory:z.string().trim().max(120).nullable().optional(),vendorId:z.string().uuid().nullable().optional()
    }).strict()
  },
  "cost.records": {
    headers: ["sourceSystem","sourceRecordId","occurredOn","category","description","amount","currency","costScope","activityType","activityId","allocationBasis","city","warehouse","vendorId"],
    required: ["sourceSystem","sourceRecordId","occurredOn","category","amount","currency","costScope","activityType"],
    schema: z.object({
      sourceSystem:z.string().trim().min(1).max(80),sourceRecordId:z.string().trim().min(1).max(160),
      occurredOn:date,category:z.string().trim().min(1).max(100),description:z.string().trim().max(240).nullable().optional(),
      amount:money,currency,costScope:z.enum(["direct","shared"]),activityType:z.enum(activityTypes),
      activityId:z.string().uuid().nullable().optional(),allocationBasis:z.enum(["completed_activities"]).nullable().optional(),
      city:z.string().trim().max(120).nullable().optional(),warehouse:z.string().trim().max(120).nullable().optional(),vendorId:z.string().uuid().nullable().optional()
    }).strict()
  },
  "growth.spend": {
    headers: ["campaignId","sourceSystem","sourceRecordId","occurredOn","amount","currency","city"],
    required: ["campaignId","sourceSystem","sourceRecordId","occurredOn","amount","currency"],
    schema: z.object({
      campaignId:z.string().uuid(),sourceSystem:z.string().trim().min(1).max(80),
      sourceRecordId:z.string().trim().min(1).max(160),occurredOn:date,amount:money,currency,
      city:z.string().trim().max(120).nullable().optional()
    }).strict()
  },
  "ops.events": {
    headers: ["entityType","entityId","eventType","eventTimestamp","sourceSystem","sourceEventId","sourceRecordId","correlationId","schemaVersion","attributes"],
    required: ["entityType","entityId","eventType","eventTimestamp","sourceSystem","sourceEventId","sourceRecordId"],
    schema: z.object({
      entityType:z.enum(entityTypes),entityId:z.string().trim().min(1).max(160),eventType:z.enum(eventTypes),
      eventTimestamp:z.string().datetime({offset:true}),sourceSystem:z.string().trim().min(1).max(80),
      sourceEventId:z.string().trim().min(1).max(160),sourceRecordId:z.string().trim().min(1).max(160),
      correlationId:z.string().trim().max(160).nullable().optional(),schemaVersion:z.string().trim().min(1).max(32),
      attributes:z.record(z.unknown())
    }).strict()
  }
};

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function parseCsv(input) {
  if (typeof input !== "string" || !input.trim()) throw badRequest("CSV content is required");
  if (Buffer.byteLength(input,"utf8") > 1_000_000) throw badRequest("CSV content exceeds the 1 MB limit");
  const text = input.replace(/^\uFEFF/,"");
  const records = [];
  let row = [], field = "", quoted = false;
  for (let i=0;i<text.length;i++) {
    const char=text[i];
    if (quoted) {
      if (char === '"' && text[i+1] === '"') { field+='"'; i++; }
      else if (char === '"') quoted=false;
      else field+=char;
    } else if (char === '"' && field.length===0) quoted=true;
    else if (char === ",") { row.push(field); field=""; }
    else if (char === "\n" || char === "\r") {
      if (char==="\r" && text[i+1]==="\n") i++;
      row.push(field); field="";
      if (row.some(value=>value.trim()!=="")) records.push(row);
      row=[];
    } else field+=char;
  }
  if (quoted) throw badRequest("CSV contains an unterminated quoted field");
  row.push(field);
  if (row.some(value=>value.trim()!=="")) records.push(row);
  if (records.length<2) throw badRequest("CSV must include a header and at least one data row");
  if (records.length>5001) throw badRequest("CSV exceeds the 5,000 data row limit");
  return records;
}

function normalizeCell(field,value) {
  const trimmed=value.trim();
  if (trimmed!=="") return trimmed;
  if (field==="attributes") return {};
  if (["completedAt","city","warehouse","productCategory","vendorId","description","activityId","allocationBasis","correlationId"].includes(field)) return undefined;
  if (field==="schemaVersion") return "1.0";
  return trimmed;
}

export function parseAndValidateImport(dataset,csv) {
  const definition=schemas[dataset];
  if (!definition) throw badRequest("Unsupported import dataset");
  const records=parseCsv(csv);
  const headers=records[0].map(value=>value.trim());
  if (headers.some(value=>!value)) throw badRequest("CSV header names cannot be blank");
  if (new Set(headers).size!==headers.length) throw badRequest("CSV contains duplicate column names");
  const unsupported=headers.filter(header=>!definition.headers.includes(header));
  const missing=definition.required.filter(header=>!headers.includes(header));
  if (unsupported.length || missing.length) {
    throw badRequest("CSV columns do not match the selected dataset", { unsupported, missing, supported:definition.headers });
  }
  const rows=[];
  for (let index=1;index<records.length;index++) {
    const cells=records[index];
    const raw={};
    headers.forEach((header,cellIndex)=>{ raw[header]=cells[cellIndex]??""; });
    const errors=[];
    if (cells.length!==headers.length) errors.push({message:"Column count does not match the header"});
    const normalized={};
    for (const header of definition.headers) {
      if (header==="schemaVersion" && !headers.includes(header)) normalized[header]="1.0";
      else if (header==="attributes" && !headers.includes(header)) normalized[header]={};
      else normalized[header]=normalizeCell(header,headers.includes(header)?(raw[header]??""):"");
    }
    if (dataset==="ops.events" && typeof normalized.attributes==="string") {
      try { normalized.attributes=normalized.attributes ? JSON.parse(normalized.attributes) : {}; }
      catch { errors.push({field:"attributes",message:"attributes must contain valid JSON"}); }
    }
    const result=definition.schema.safeParse(normalized);
    if (!result.success) {
      for (const issue of result.error.issues) errors.push({field:issue.path.join("."),message:issue.message});
    }
    if (result.success && dataset==="cost.activities") {
      if (result.data.status==="completed" && !result.data.completedAt) errors.push({field:"completedAt",message:"completedAt is required when status is completed"});
      if (result.data.status!=="completed" && result.data.completedAt) errors.push({field:"completedAt",message:"completedAt must be empty unless status is completed"});
    }
    if (result.success && dataset==="cost.records") {
      if (result.data.costScope==="direct" && !result.data.activityId) errors.push({field:"activityId",message:"Direct cost records must reference an activity"});
      if (result.data.costScope==="shared" && (result.data.activityId || result.data.allocationBasis!=="completed_activities")) errors.push({field:"allocationBasis",message:"Shared costs require completed_activities allocation and no activityId"});
      if (result.data.costScope==="direct" && result.data.allocationBasis) errors.push({field:"allocationBasis",message:"Direct costs do not use an allocation basis"});
    }
    if (result.success && dataset==="ops.events" && Buffer.byteLength(JSON.stringify(result.data.attributes),"utf8")>10000) {
      errors.push({field:"attributes",message:"Event attributes exceed the 10 KB limit"});
    }
    rows.push({
      rowNumber:index+1,rawRow:raw,normalizedRow:result.success&&errors.length===0?result.data:null,
      validationErrors:errors,status:errors.length?"invalid":"valid"
    });
  }
  return { rows, headers, rowCount:rows.length, validRowCount:rows.filter(row=>row.status==="valid").length,
    invalidRowCount:rows.filter(row=>row.status==="invalid").length };
}
