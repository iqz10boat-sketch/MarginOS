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
      `SELECT r.id,r.name,r.growth_metric_run_id,r.cost_metric_run_id,r.formula_version,
              r.results->'growth'->'projected'->>'customerAcquisitionCost' AS projected_cac,
              r.results->'growth'->'projected'->>'monthlyContribution' AS projected_monthly_contribution,
              r.results->'growth'->>'currency' AS growth_currency,
              r.results->'cost'->>'projectedTotalAttributableCost' AS projected_total_cost,
              r.results->'cost'->>'currency' AS cost_currency,
              r.created_at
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
    const found = await client.query("SELECT * FROM scenario_runs WHERE tenant_id=$1 AND id=$2", [req.auth.tenantId, parsed.data]);
    return found.rows[0] ?? null;
  }, req.auth.userId);
  if (!result) throw notFound("Scenario run not found");
  ok(res, result);
}));
export default router;
