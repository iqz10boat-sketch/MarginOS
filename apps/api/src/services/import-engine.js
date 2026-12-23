import { z } from "zod";
import { badRequest } from "../lib/errors.js";

export const MAX_CSV_BYTES = 1_500_000;
export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_COLUMNS = 32;
export const MAX_CELL_CHARACTERS = 4_000;

const activityTypes = ["delivery","pickup","repair","service_visit","vehicle_trip","fulfilled_order"];
const entityTypes = ["order","delivery_task","pickup_task","service_task","vehicle","trip","vendor","warehouse","worker","customer"];
const eventTypes = ["TASK_FAILED","DELIVERY_FAILED","PICKUP_FAILED","SERVICE_FAILED","SLA_BREACHED","TASK_DELAYED","TASK_COMPLETED","TASK_DISPATCHED","VEHICLE_IDLE","OUT_OF_STOCK","TASK_CANCELLED"];
const date = z.string().date();
const datetime = z.string().datetime({ offset: true });
const currency = z.string().regex(/^[A-Z]{3}$/);
const money = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const optionalText = max => z.string().trim().max(max).optional().nullable();
const requiredText = max => z.string().trim().min(1).max(max);

function validateEventAttributes(attributes, ctx) {
  for (const key of ["financialExposure","minutesLate","durationMinutes"]) {
    if (attributes[key] === undefined) continue;
    const value = attributes[key];
    if (typeof value !== "string" || !/^(\d{1,16})(\.\d{1,8})?$/.test(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["attributes", key], message: key + " must be a non-negative decimal string" });
    }
  }
}

const templates = {
  ops_event: {
    title: "OpsRadar event",
    description: "Append operational events and let the existing OpsRadar rules create reviewable findings.",
    readPermission: "ops.read", writePermission: "ops.write",
    required: ["entityType","entityId","eventType","eventTimestamp","sourceSystem","sourceEventId","sourceRecordId"],
    optional: ["correlationId","schemaVersion","attributesJson"],
    columns: ["entityType","entityId","eventType","eventTimestamp","sourceSystem","sourceEventId","sourceRecordId","correlationId","schemaVersion","attributesJson"],
    schema: z.object({
      entityType: z.enum(entityTypes), entityId: requiredText(160),
      eventType: z.enum(eventTypes), eventTimestamp: datetime,
      sourceSystem: requiredText(80), sourceEventId: requiredText(160),
      sourceRecordId: requiredText(160), correlationId: optionalText(160),
      schemaVersion: requiredText(32).default("1.0"), attributes: z.record(z.unknown()).default({})
    }).strict().superRefine((value, ctx) => validateEventAttributes(value.attributes, ctx)),
    toBody(row) {
      let attributes = {};
      if (row.attributesJson) {
        try { attributes = JSON.parse(row.attributesJson); }
        catch { throw new Error("attributesJson must contain valid JSON"); }
        if (!attributes || Array.isArray(attributes) || typeof attributes !== "object") {
          throw new Error("attributesJson must be a JSON object");
        }
        if (Buffer.byteLength(JSON.stringify(attributes), "utf8") > 10_000) {
          throw new Error("attributesJson exceeds the 10 KB limit");
        }
      }
      return {
        entityType: row.entityType, entityId: row.entityId,
        eventType: row.eventType, eventTimestamp: row.eventTimestamp,
        sourceSystem: row.sourceSystem, sourceEventId: row.sourceEventId,
        sourceRecordId: row.sourceRecordId,
        ...(row.correlationId ? { correlationId: row.correlationId } : {}),
        ...(row.schemaVersion ? { schemaVersion: row.schemaVersion } : {}),
        attributes
      };
    },
    idempotencyField: "sourceEventId"
  },
  cost_activity: {
    title: "Cost activity",
    description: "Import delivery, pickup, repair and other activity records used by Cost Intelligence denominators.",
    readPermission: "cost.read", writePermission: "cost.write",
    required: ["sourceSystem","sourceRecordId","activityType","status","activityTimestamp"],
    optional: ["completedAt","city","warehouse","vendorId","productCategory"],
    columns: ["sourceSystem","sourceRecordId","activityType","status","activityTimestamp","completedAt","city","warehouse","vendorId","productCategory"],
    schema: z.object({
      sourceSystem: requiredText(80), sourceRecordId: requiredText(160),
      activityType: z.enum(activityTypes), status: z.enum(["completed","failed","cancelled","in_progress"]),
      activityTimestamp: datetime, completedAt: datetime.optional().nullable(),
      city: optionalText(120), warehouse: optionalText(120),
      vendorId: z.string().uuid().optional().nullable(), productCategory: optionalText(120)
    }).strict().superRefine((value, ctx) => {
      if (value.status === "completed" && !value.completedAt) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["completedAt"], message: "completedAt is required when status is completed" });
      }
      if (value.status !== "completed" && value.completedAt) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["completedAt"], message: "completedAt must be empty unless status is completed" });
      }
    }),
    toBody: row => row,
    idempotencyField: "sourceRecordId"
  },
  cost_record: {
    title: "Cost record",
    description: "Import direct costs linked to an activity or shared costs allocated by completed activities.",
    readPermission: "cost.read", writePermission: "cost.write",
    required: ["sourceSystem","sourceRecordId","occurredOn","category","amount","currency","costScope","activityType"],
    optional: ["description","activityId","allocationBasis","city","warehouse","vendorId"],
    columns: ["sourceSystem","sourceRecordId","occurredOn","category","description","amount","currency","costScope","activityType","activityId","allocationBasis","city","warehouse","vendorId"],
    schema: z.object({
      sourceSystem: requiredText(80), sourceRecordId: requiredText(160),
      occurredOn: date, category: requiredText(100), description: optionalText(240),
      amount: money, currency, costScope: z.enum(["direct","shared"]),
      activityType: z.enum(activityTypes), activityId: z.string().uuid().optional().nullable(),
      allocationBasis: z.enum(["completed_activities"]).optional().nullable(),
      city: optionalText(120), warehouse: optionalText(120), vendorId: z.string().uuid().optional().nullable()
    }).strict().superRefine((value, ctx) => {
      if (value.costScope === "direct" && !value.activityId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["activityId"], message: "Direct cost records must reference an activity" });
      }
      if (value.costScope === "direct" && value.allocationBasis) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allocationBasis"], message: "Direct cost records do not use an allocation basis" });
      }
      if (value.costScope === "shared" && (value.activityId || value.allocationBasis !== "completed_activities")) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["allocationBasis"], message: "Shared cost records require completed_activities allocation and no activity ID" });
      }
    }),
    toBody: row => row,
    idempotencyField: "sourceRecordId"
  },
  growth_spend: {
    title: "GrowthPayback spend",
    description: "Import campaign spend after campaigns already exist in the workspace.",
    readPermission: "growth.read", writePermission: "growth.write",
    required: ["campaignId","sourceSystem","sourceRecordId","occurredOn","amount","currency"],
    optional: ["city"],
    columns: ["campaignId","sourceSystem","sourceRecordId","occurredOn","amount","currency","city"],
    schema: z.object({
      campaignId: z.string().uuid(), sourceSystem: requiredText(80),
      sourceRecordId: requiredText(160), occurredOn: date,
      amount: money, currency, city: optionalText(120)
    }).strict(),
    toBody: row => row,
    idempotencyField: "sourceRecordId"
  }
};

export const IMPORT_TEMPLATES = Object.freeze(templates);

export function parseCsv(text) {
  if (typeof text !== "string" || !text.trim()) throw badRequest("CSV content is required");
  if (Buffer.byteLength(text, "utf8") > MAX_CSV_BYTES) throw badRequest("CSV file exceeds the 1.5 MB limit");
  if (text.includes("\u0000")) throw badRequest("CSV contains a null byte");
  const source = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false, closedQuote = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closedQuote = true; }
      } else field += ch;
      if (field.length > MAX_CELL_CHARACTERS) throw badRequest("A CSV field exceeds the 4,000 character limit");
      continue;
    }
    if (closedQuote && ch !== "," && ch !== "\r" && ch !== "\n") throw badRequest("Unexpected characters after a quoted CSV field");
    if (ch === '"' && field.length === 0 && !closedQuote) quoted = true;
    else if (ch === ",") { row.push(field); field = ""; closedQuote = false; }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = []; field = ""; closedQuote = false;
    } else {
      if (ch === '"') throw badRequest("A quote inside an unquoted CSV field must be escaped");
      field += ch;
    }
    if (field.length > MAX_CELL_CHARACTERS) throw badRequest("A CSV field exceeds the 4,000 character limit");
  }
  if (quoted) throw badRequest("CSV contains an unclosed quoted field");
  if (field.length || row.length || closedQuote) {
    row.push(field);
    if (row.some(value => value.trim() !== "")) rows.push(row);
  }
  if (!rows.length) throw badRequest("CSV must include a header row and at least one data row");
  if (rows.length < 2) throw badRequest("CSV must include at least one data row");
  const headers = rows[0].map(value => value.trim());
  if (!headers.length || headers.length > MAX_IMPORT_COLUMNS) throw badRequest("CSV must contain between 1 and 32 columns");
  if (headers.some(header => !header)) throw badRequest("CSV headers cannot be empty");
  const folded = headers.map(header => header.toLowerCase());
  if (new Set(folded).size !== folded.length) throw badRequest("CSV contains duplicate column headers");
  if (rows.length - 1 > MAX_IMPORT_ROWS) throw badRequest("CSV may contain at most 500 data rows");
  return { headers, data: rows.slice(1).map((values, index) => ({ rowNumber: index + 2, values })) };
}

function blankToUndefined(value) {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function validateImportCsv(sourceType, csvText) {
  const template = IMPORT_TEMPLATES[sourceType];
  if (!template) throw badRequest("Unsupported import source type");
  const parsed = parseCsv(csvText);
  const allowed = new Set(template.columns);
  const missing = template.required.filter(name => !parsed.headers.includes(name));
  const unexpected = parsed.headers.filter(name => !allowed.has(name));
  if (missing.length || unexpected.length) {
    throw badRequest("CSV columns do not match the selected import template", { missing, unexpected, expected: template.columns });
  }
  const seen = new Set();
  const normalized = parsed.data.map(item => {
    const raw = Object.fromEntries(parsed.headers.map((header, index) => [header, item.values[index] ?? ""]));
    const errors = [];
    if (item.values.length !== parsed.headers.length) {
      errors.push({ code: "column_count", message: "Row has " + item.values.length + " columns; expected " + parsed.headers.length + "." });
    }
    let value = null;
    try {
      const mapped = Object.fromEntries(Object.entries(raw).map(([key, cell]) => [key, blankToUndefined(cell)]));
      const parsedBody = template.schema.safeParse(template.toBody(mapped));
      if (!parsedBody.success) {
        for (const issue of parsedBody.error.issues) errors.push({ code: "validation", field: issue.path.join("."), message: issue.message });
      } else value = parsedBody.data;
    } catch (error) {
      errors.push({ code: "mapping", message: error.message });
    }
    const identity = value?.sourceSystem && value[template.idempotencyField]
      ? value.sourceSystem + ":" + value[template.idempotencyField] : null;
    if (identity && seen.has(identity)) errors.push({
      code: "duplicate_in_file", field: template.idempotencyField,
      message: "This source identifier appears more than once in the same file."
    });
    if (identity) seen.add(identity);
    return { rowNumber: item.rowNumber, raw, normalized: errors.length ? null : value,
      status: errors.length ? "invalid" : "valid", errors };
  });
  const validRowCount = normalized.filter(row => row.status === "valid").length;
  const invalidRowCount = normalized.length - validRowCount;
  return { headers: parsed.headers, rows: normalized, rowCount: normalized.length,
    validRowCount, invalidRowCount, status: invalidRowCount ? "needs_review" : "ready" };
}
