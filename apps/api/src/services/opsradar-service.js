import {createHash} from "node:crypto";
import Decimal from "decimal.js";
import {writeAudit} from "../lib/audit.js";
import {badRequest,conflict,notFound} from "../lib/errors.js";
import {classifyOperationalEvent,scoreOperationalException} from "./opsradar-engine.js";
const failureTypes=["TASK_FAILED","DELIVERY_FAILED","PICKUP_FAILED","SERVICE_FAILED"];
const sha256=value=>createHash("sha256").update(value).digest("hex");
function canonicalize(value){
  if(Array.isArray(value))return value.map(canonicalize);
  if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalize(value[key])]));
  return value;
}
function validateAttributes(attributes){
  for(const key of ["financialExposure","minutesLate","durationMinutes"]){
    if(attributes[key]===undefined)continue;
    if(typeof attributes[key]!=="string")throw badRequest(key+" must be a decimal string");
    let amount;try{amount=new Decimal(attributes[key]);}catch{throw badRequest(key+" must be a valid decimal string");}
    if(!amount.isFinite()||amount.lt(0))throw badRequest(key+" must be finite and non-negative");
  }
}
export async function ingestOperationalEvent(client,{tenantId,actorId,requestId,event}){
  validateAttributes(event.attributes);
  const locks=[tenantId+":entity:"+event.entityType+":"+event.entityId,...(event.correlationId?[tenantId+":correlation:"+event.correlationId]:[])].sort();
  for(const key of locks)await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[key]);
  const payloadHash=sha256(JSON.stringify(canonicalize(event)));
  const inserted=await client.query(
    `INSERT INTO operational_events
      (tenant_id,entity_type,entity_id,event_type,event_timestamp,source_system,source_event_id,
       source_record_id,correlation_id,schema_version,payload_hash,attributes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
     ON CONFLICT (tenant_id,source_system,source_event_id) DO NOTHING
     RETURNING id,entity_type,entity_id,event_type,event_timestamp,ingested_at,source_system,
       source_event_id,source_record_id,correlation_id,schema_version,attributes`,
    [tenantId,event.entityType,event.entityId,event.eventType,event.eventTimestamp,event.sourceSystem,
     event.sourceEventId,event.sourceRecordId,event.correlationId??null,event.schemaVersion,payloadHash,
     JSON.stringify(event.attributes)]
  );
  let stored=inserted.rows[0],duplicate=false;
  if(!stored){
    const existing=await client.query(
      `SELECT id,entity_type,entity_id,event_type,event_timestamp,ingested_at,source_system,
              source_event_id,source_record_id,correlation_id,schema_version,attributes,payload_hash
       FROM operational_events WHERE tenant_id=$1 AND source_system=$2 AND source_event_id=$3 FOR UPDATE`,
      [tenantId,event.sourceSystem,event.sourceEventId]
    );
    if(!existing.rowCount)throw conflict("Event identifier conflict; retry with the same source event ID");
    if(existing.rows[0].payload_hash!==payloadHash)throw conflict("Source event ID was reused with a different payload");
    stored=existing.rows[0];duplicate=true;
  }
  if(!duplicate){
    const related=await client.query(
      `SELECT id,event_type,event_timestamp,source_system,source_event_id,source_record_id,correlation_id
       FROM operational_events
       WHERE tenant_id=$1
         AND event_timestamp BETWEEN $4::timestamptz-interval '24 hours' AND $4::timestamptz+interval '24 hours'
         AND ((entity_type=$2 AND entity_id=$3) OR ($5::text IS NOT NULL AND correlation_id=$5))
       ORDER BY event_timestamp ASC,id ASC LIMIT 50`,
      [tenantId,event.entityType,event.entityId,event.eventTimestamp,event.correlationId??null]
    );
    const priorFailures=related.rows.filter(row=>row.id!==stored.id&&failureTypes.includes(row.event_type)).length;
    const findings=classifyOperationalEvent({eventType:event.eventType,attributes:event.attributes},priorFailures);
    const evidence={
      triggeringEvent:{
        id:stored.id,entityType:stored.entity_type,entityId:stored.entity_id,eventType:stored.event_type,
        eventTimestamp:stored.event_timestamp,sourceSystem:stored.source_system,sourceEventId:stored.source_event_id,
        sourceRecordId:stored.source_record_id,correlationId:stored.correlation_id,attributes:stored.attributes
      },
      relatedEvents:related.rows.filter(row=>row.id!==stored.id).map(row=>({
        id:row.id,eventType:row.event_type,eventTimestamp:row.event_timestamp,
        sourceSystem:row.source_system,sourceEventId:row.source_event_id,
        sourceRecordId:row.source_record_id,correlationId:row.correlation_id
      }))
    };
    for(const finding of findings){
      const score=scoreOperationalException({severity:finding.severity,attributes:event.attributes,repeated:finding.code==="REPEATED_FAILURE"});
      await client.query(
        `INSERT INTO operational_exceptions
          (tenant_id,event_id,entity_type,entity_id,code,severity,priority_score,score_factors,recommendation,evidence)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::jsonb)
         ON CONFLICT (tenant_id,event_id,code) DO NOTHING`,
        [tenantId,stored.id,event.entityType,event.entityId,finding.code,finding.severity,
         score.score,JSON.stringify(score.factors),finding.recommendation,JSON.stringify(evidence)]
      );
    }
    await writeAudit(client,{
      tenantId,actorId,action:"operational_event.ingested",resourceType:"operational_event",
      resourceId:stored.id,requestId,metadata:{sourceSystem:event.sourceSystem,eventType:event.eventType,findingCount:findings.length}
    });
  }
  const exceptions=await client.query(
    `SELECT id,code,severity,priority_score,score_factors,recommendation,status,created_at
     FROM operational_exceptions WHERE tenant_id=$1 AND event_id=$2 ORDER BY priority_score DESC,created_at ASC`,
    [tenantId,stored.id]
  );
  return {event:stored,duplicate,exceptions:exceptions.rows};
}
export async function listOperationalEvents(client,{tenantId,filters,limit,offset}){
  const clauses=["tenant_id=$1"],values=[tenantId];
  if(filters.entityType){values.push(filters.entityType);clauses.push("entity_type=$"+values.length);}
  if(filters.eventType){values.push(filters.eventType);clauses.push("event_type=$"+values.length);}
  if(filters.from){values.push(filters.from);clauses.push("event_timestamp >= $"+values.length);}
  if(filters.to){values.push(filters.to);clauses.push("event_timestamp <= $"+values.length);}
  const where=clauses.join(" AND ");
  const count=await client.query("SELECT count(*)::int AS total FROM operational_events WHERE "+where,values);
  const rows=await client.query(
    `SELECT id,entity_type,entity_id,event_type,event_timestamp,ingested_at,source_system,
            source_event_id,source_record_id,correlation_id,schema_version,attributes
     FROM operational_events WHERE ${where}
     ORDER BY event_timestamp DESC,ingested_at DESC LIMIT $${values.length+1} OFFSET $${values.length+2}`,
    [...values,limit,offset]
  );
  return {items:rows.rows,total:count.rows[0].total};
}
export async function listOperationalExceptions(client,{tenantId,status,severity,limit,offset}){
  const clauses=["e.tenant_id=$1"],values=[tenantId];
  if(status!=="all"){values.push(status);clauses.push("e.status=$"+values.length);}
  if(severity){values.push(severity);clauses.push("e.severity=$"+values.length);}
  const where=clauses.join(" AND ");
  const count=await client.query("SELECT count(*)::int AS total FROM operational_exceptions e WHERE "+where,values);
  const rows=await client.query(
    `SELECT e.id,e.event_id,e.entity_type,e.entity_id,e.code,e.severity,e.priority_score,
            e.score_factors,e.recommendation,e.status,e.created_at,e.reviewed_at,
            v.event_type,v.event_timestamp,v.source_system,v.source_record_id,v.correlation_id
     FROM operational_exceptions e
     JOIN operational_events v ON v.tenant_id=e.tenant_id AND v.id=e.event_id
     WHERE ${where}
     ORDER BY CASE e.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
              e.priority_score DESC,e.created_at DESC LIMIT $${values.length+1} OFFSET $${values.length+2}`,
    [...values,limit,offset]
  );
  return {items:rows.rows,total:count.rows[0].total};
}
export async function getOperationalException(client,{tenantId,exceptionId}){
  const result=await client.query(
    `SELECT e.id,e.event_id,e.entity_type,e.entity_id,e.code,e.severity,e.priority_score,e.score_factors,
            e.recommendation,e.evidence,e.status,e.resolution_note,e.reviewed_by,e.reviewed_at,
            e.created_at,e.updated_at,v.event_type,v.event_timestamp,v.ingested_at,v.source_system,
            v.source_event_id,v.source_record_id,v.correlation_id,v.schema_version,v.attributes AS event_attributes
     FROM operational_exceptions e
     JOIN operational_events v ON v.tenant_id=e.tenant_id AND v.id=e.event_id
     WHERE e.tenant_id=$1 AND e.id=$2`,
    [tenantId,exceptionId]
  );
  return result.rows[0]??null;
}
export async function resolveOperationalException(client,{tenantId,actorId,requestId,exceptionId,resolution,resolutionNote}){
  const result=await client.query(
    `UPDATE operational_exceptions SET status=$3,resolution_note=$4,reviewed_by=$5,reviewed_at=now(),updated_at=now()
     WHERE tenant_id=$1 AND id=$2 AND status='open'
     RETURNING id,event_id,code,status,resolution_note,reviewed_by,reviewed_at`,
    [tenantId,exceptionId,resolution,resolutionNote,actorId]
  );
  if(!result.rowCount)throw notFound("Open operational exception not found");
  await writeAudit(client,{
    tenantId,actorId,action:"operational_exception.resolved",resourceType:"operational_exception",
    resourceId:exceptionId,requestId,metadata:{resolution}
  });
  return result.rows[0];
}
