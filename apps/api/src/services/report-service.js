import { writeAudit } from "../lib/audit.js";
import { badRequest, notFound } from "../lib/errors.js";

const reportTypes = ["workspace_summary","finance_summary","growth_summary","operations_summary"];
function validateWindow(body) {
  if (body.from && body.to && Date.parse(body.from)>Date.parse(body.to)) {
    throw badRequest("Report range start must be before end");
  }
}
const windowClause = (column, from, to, values) => {
  const parts=[];
  if(from){values.push(from);parts.push(column+" >= $"+values.length);}
  if(to){values.push(to);parts.push(column+" <= $"+values.length);}
  return parts.length ? " AND "+parts.join(" AND ") : "";
};

async function financeSummary(client,{from,to}) {
  const values=[];
  const window=windowClause("created_at",from,to,values);
  const runs=await client.query(
    `SELECT id,city,activity_type,period_start,period_end,currency,total_attributable_cost::text,
            completed_activity_count,cost_per_completed_activity::text,cost_variance::text,created_at
     FROM cost_metric_runs WHERE true ${window} ORDER BY created_at DESC LIMIT 100`,values);
  const activities=await client.query(
    "SELECT status,count(*)::int AS count FROM cost_activities GROUP BY status ORDER BY status");
  const costRecords=await client.query(
    "SELECT currency,count(*)::int AS count,COALESCE(sum(amount),0)::text AS amount FROM cost_records GROUP BY currency ORDER BY currency");
  return {
    metricRunCount:runs.rowCount,activityStatusCounts:activities.rows,costByCurrency:costRecords.rows,
    latestMetricRuns:runs.rows.slice(0,20),
    metricRunIds:runs.rows.map(row=>row.id)
  };
}

async function growthSummary(client,{from,to}) {
  const values=[];
  const window=windowClause("created_at",from,to,values);
  const runs=await client.query(
    `SELECT id,campaign_id,acquisition_period_start,acquisition_period_end,contribution_month,currency,
            attributed_spend::text,acquired_customer_equivalents::text,customer_acquisition_cost::text,
            monthly_contribution_per_active_customer::text,cac_payback_months::text,
            recorded_retention_rate::text,monthly_economics_coverage_rate::text,created_at
     FROM growth_metric_runs WHERE true ${window} ORDER BY created_at DESC LIMIT 100`,values);
  const campaigns=await client.query("SELECT status,count(*)::int AS count FROM marketing_campaigns GROUP BY status ORDER BY status");
  const acquisitions=await client.query(
    "SELECT count(*)::int AS acquisition_events FROM customer_acquisitions");
  const spend=await client.query(
    "SELECT currency,count(*)::int AS count,COALESCE(sum(amount),0)::text AS amount FROM marketing_spend GROUP BY currency ORDER BY currency");
  return {
    metricRunCount:runs.rowCount,campaignStatusCounts:campaigns.rows,
    acquisitionEventCount:acquisitions.rows[0].acquisition_events,spendByCurrency:spend.rows,
    latestMetricRuns:runs.rows.slice(0,20),metricRunIds:runs.rows.map(row=>row.id)
  };
}

async function operationsSummary(client,{from,to}) {
  const values=[];
  const window=windowClause("created_at",from,to,values);
  const events=await client.query(
    `SELECT event_type,count(*)::int AS count FROM operational_events WHERE true ${window}
     GROUP BY event_type ORDER BY count DESC,event_type`,values);
  const exceptions=await client.query(
    `SELECT status,severity,count(*)::int AS count FROM operational_exceptions WHERE true ${window}
     GROUP BY status,severity ORDER BY status,severity`,values);
  const recent=await client.query(
    `SELECT id,code,severity,priority_score,status,entity_type,entity_id,recommendation,created_at
     FROM operational_exceptions WHERE true ${window}
     ORDER BY priority_score DESC,created_at DESC LIMIT 50`,values);
  return {
    eventTypeCounts:events.rows,exceptionCounts:exceptions.rows,
    recentExceptions:recent.rows,exceptionIds:recent.rows.map(row=>row.id)
  };
}

export async function createReportRun(client,{tenantId,actorId,requestId,body}) {
  if(!reportTypes.includes(body.reportType))throw badRequest("Unsupported report type");
  validateWindow(body);
  const options={from:body.from??null,to:body.to??null};
  const results={};
  const lineage={};
  if(["finance_summary","workspace_summary"].includes(body.reportType)){
    results.finance=await financeSummary(client,options);
    lineage.costMetricRunIds=results.finance.metricRunIds;
  }
  if(["growth_summary","workspace_summary"].includes(body.reportType)){
    results.growth=await growthSummary(client,options);
    lineage.growthMetricRunIds=results.growth.metricRunIds;
  }
  if(["operations_summary","workspace_summary"].includes(body.reportType)){
    results.operations=await operationsSummary(client,options);
    lineage.operationalExceptionIds=results.operations.exceptionIds;
  }
  const formulaVersion="marginos-report-v1";
  const saved=await client.query(
    `INSERT INTO report_runs(tenant_id,report_type,name,parameters,results,source_lineage,formula_version,created_by)
     VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8) RETURNING id,created_at`,
    [tenantId,body.reportType,body.name,JSON.stringify(options),JSON.stringify(results),JSON.stringify(lineage),formulaVersion,actorId]
  );
  await writeAudit(client,{tenantId,actorId,action:"report.generated",resourceType:"report_run",
    resourceId:saved.rows[0].id,requestId,metadata:{reportType:body.reportType,formulaVersion}});
  return {id:saved.rows[0].id,reportType:body.reportType,name:body.name,parameters:options,
    results,sourceLineage:lineage,formulaVersion,createdAt:saved.rows[0].created_at};
}

export async function listReportRuns(client,{limit,offset}) {
  const count=await client.query("SELECT count(*)::int AS total FROM report_runs");
  const rows=await client.query(
    `SELECT id,report_type,name,parameters,formula_version,created_at
     FROM report_runs ORDER BY created_at DESC LIMIT $1 OFFSET $2`,[limit,offset]);
  return {items:rows.rows,total:count.rows[0].total};
}

export async function getReportRun(client,{tenantId,reportId}) {
  const found=await client.query("SELECT * FROM report_runs WHERE tenant_id=$1 AND id=$2",[tenantId,reportId]);
  if(!found.rowCount)throw notFound("Report run not found");
  return found.rows[0];
}
