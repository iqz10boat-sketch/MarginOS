import { writeAudit } from "../lib/audit.js";
import { notFound } from "../lib/errors.js";
import { calculateScenario } from "./scenario-engine.js";

export async function createScenarioRun(client, { tenantId, actorId, requestId, body }) {
  const growthResult = await client.query(
    `SELECT id,currency,attributed_spend::text,acquired_customer_equivalents::text,
            customer_acquisition_cost::text,monthly_contribution_per_active_customer::text,
            weighted_active_contribution::text,recorded_retention_rate::text,
            monthly_economics_coverage_rate::text,formula_version,source_lineage
     FROM growth_metric_runs WHERE tenant_id=$1 AND id=$2`,
    [tenantId, body.growthMetricRunId]
  );
  if (!growthResult.rowCount) throw notFound("GrowthPayback baseline not found in this workspace");

  let cost = null;
  if (body.costMetricRunId) {
    const costResult = await client.query(
      `SELECT id,currency,total_attributable_cost::text,completed_activity_count,
              cost_per_completed_activity::text,formula_version,source_lineage
       FROM cost_metric_runs WHERE tenant_id=$1 AND id=$2`,
      [tenantId, body.costMetricRunId]
    );
    if (!costResult.rowCount) throw notFound("Cost Intelligence baseline not found in this workspace");
    cost = costResult.rows[0];
  }

  const assumptions = {
    marketingSpendChangePct: body.marketingSpendChangePct,
    acquisitionVolumeChangePct: body.acquisitionVolumeChangePct,
    contributionPerActiveChangePct: body.contributionPerActiveChangePct,
    retentionChangePp: body.retentionChangePp,
    activityVolumeChangePct: body.activityVolumeChangePct,
    costPerActivityChangePct: body.costPerActivityChangePct
  };
  const results = calculateScenario({ growth: growthResult.rows[0], cost, assumptions });
  const sourceLineage = {
    growthMetricRunId: growthResult.rows[0].id,
    growthFormulaVersion: growthResult.rows[0].formula_version,
    growthSourceLineage: growthResult.rows[0].source_lineage,
    costMetricRunId: cost?.id ?? null,
    costFormulaVersion: cost?.formula_version ?? null,
    costSourceLineage: cost?.source_lineage ?? null
  };
  const saved = await client.query(
    `INSERT INTO scenario_runs
      (tenant_id,name,growth_metric_run_id,cost_metric_run_id,formula_version,assumptions,results,source_lineage,created_by)
     VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9)
     RETURNING id,created_at`,
    [tenantId,body.name,growthResult.rows[0].id,cost?.id ?? null,results.formulaVersion,
      JSON.stringify(assumptions),JSON.stringify(results),JSON.stringify(sourceLineage),actorId]
  );
  await writeAudit(client,{
    tenantId,actorId,action:"scenario.calculated",resourceType:"scenario_run",resourceId:saved.rows[0].id,
    requestId,metadata:{growthMetricRunId:growthResult.rows[0].id,costMetricRunId:cost?.id??null,formulaVersion:results.formulaVersion}
  });
  return { id:saved.rows[0].id,name:body.name,growthMetricRunId:growthResult.rows[0].id,costMetricRunId:cost?.id??null,createdAt:saved.rows[0].created_at,formulaVersion:results.formulaVersion,assumptions,results,sourceLineage };
}
