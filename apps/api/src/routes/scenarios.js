import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute, ok, pagination } from "../lib/http.js";
import { badRequest, notFound } from "../lib/errors.js";
import { createScenarioRun } from "../services/scenario-service.js";

const router = Router();
router.use(authenticate);
const pct = (min, max) => z.number().finite().min(min).max(max);
const createSchema = z.object({
  name: z.string().trim().min(2).max(160),
  growthMetricRunId: z.string().uuid(),
  costMetricRunId: z.string().uuid().optional().nullable(),
  marketingSpendChangePct: pct(-100, 1000).default(0),
  acquisitionVolumeChangePct: pct(-99, 1000).default(0),
  contributionPerActiveChangePct: pct(-100, 1000).default(0),
  retentionChangePp: pct(-100, 100).default(0),
  activityVolumeChangePct: pct(-100, 1000).default(0),
  costPerActivityChangePct: pct(-100, 1000).default(0)
}).strict();

router.get("/baselines", requirePermission("scenario.read"), asyncRoute(async (req, res) => {
  const { limit, offset, page } = pagination(req.query);
  const result = await withTenant(req.auth.tenantId, async client => {
    const growthCount = await client.query("SELECT count(*)::int AS total FROM growth_metric_runs");
    const growthRows = await client.query(
      `SELECT r.id,r.campaign_id AS "campaignId",c.name AS "campaignName",
              r.acquisition_period_start AS "acquisitionPeriodStart",
              r.acquisition_period_end AS "acquisitionPeriodEnd",
              r.contribution_month AS "contributionMonth",r.currency,
              r.attributed_spend::text AS "attributedSpend",
              r.acquired_customer_equivalents::text AS "acquiredCustomerEquivalents",
              r.customer_acquisition_cost::text AS "customerAcquisitionCost",
              r.monthly_contribution_per_active_customer::text AS "monthlyContributionPerActiveCustomer",
              r.weighted_active_contribution::text AS "weightedActiveContribution",
              r.recorded_retention_rate::text AS "recordedRetentionRate",
              r.monthly_economics_coverage_rate::text AS "economicsCoverageRate",
              r.formula_version AS "formulaVersion",r.created_at AS "createdAt"
       FROM growth_metric_runs r
       JOIN marketing_campaigns c ON c.tenant_id=r.tenant_id AND c.id=r.campaign_id
       ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    const costCount = await client.query("SELECT count(*)::int AS total FROM cost_metric_runs");
    const costRows = await client.query(
      `SELECT id,city,activity_type AS "activityType",period_start AS "periodStart",
              period_end AS "periodEnd",currency,total_attributable_cost::text AS "totalAttributableCost",
              completed_activity_count AS "completedActivityCount",
              cost_per_completed_activity::text AS "costPerCompletedActivity",
              formula_version AS "formulaVersion",created_at AS "createdAt"
       FROM cost_metric_runs ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return {
      growth: { items: growthRows.rows, total: growthCount.rows[0].total },
      cost: { items: costRows.rows, total: costCount.rows[0].total }
    };
  }, req.auth.userId);
  ok(res, { ...result, page, limit });
}));

router.post("/runs", requirePermission("scenario.write"), asyncRoute(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Scenario validation failed", parsed.error.flatten());
  const result = await withTenant(req.auth.tenantId, client => createScenarioRun(client, {
    tenantId: req.auth.tenantId, actorId: req.auth.userId, requestId: req.requestId, body: parsed.data
  }), req.auth.userId);
  ok(res, result, 201);
}));

router.get("/runs", requirePermission("scenario.read"), asyncRoute(async (req, res) => {
  const { limit, offset, page } = pagination(req.query);
  const result = await withTenant(req.auth.tenantId, async client => {
    const count = await client.query("SELECT count(*)::int AS total FROM scenario_runs");
    const rows = await client.query(
      `SELECT r.id,r.name,r.growth_metric_run_id AS "growthMetricRunId",
              r.cost_metric_run_id AS "costMetricRunId",r.formula_version AS "formulaVersion",
              r.results->'growth'->'projected'->>'customerAcquisitionCost' AS "projectedCac",
              r.results->'growth'->'projected'->>'monthlyContribution' AS "projectedMonthlyContribution",
              r.results->'growth'->>'currency' AS "growthCurrency",
              r.results->'cost'->>'projectedTotalAttributableCost' AS "projectedTotalCost",
              r.created_at AS "createdAt"
       FROM scenario_runs r ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return { items: rows.rows, total: count.rows[0].total };
  }, req.auth.userId);
  ok(res, { ...result, page, limit, pages: Math.ceil(result.total / limit) });
}));

router.get("/runs/:runId", requirePermission("scenario.read"), asyncRoute(async (req, res) => {
  const parsed = z.string().uuid().safeParse(req.params.runId);
  if (!parsed.success) throw badRequest("Invalid scenario run ID");
  const result = await withTenant(req.auth.tenantId, async client => {
    const found = await client.query(
      `SELECT id,name,growth_metric_run_id AS "growthMetricRunId",
              cost_metric_run_id AS "costMetricRunId",formula_version AS "formulaVersion",
              assumptions,results,source_lineage AS "sourceLineage",
              created_by AS "createdBy",created_at AS "createdAt"
       FROM scenario_runs WHERE tenant_id=$1 AND id=$2`,
      [req.auth.tenantId, parsed.data]
    );
    return found.rows[0] ?? null;
  }, req.auth.userId);
  if (!result) throw notFound("Scenario run not found");
  ok(res, result);
}));
export default router;
