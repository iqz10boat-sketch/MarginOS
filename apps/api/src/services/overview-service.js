import { hasPermission } from "../middleware/permissions.js";
import { IMPORT_TEMPLATES } from "./import-engine.js";

export function getOverviewSectionsForRole(role) {
  return {
    spend: hasPermission(role, "spend.read"),
    operations: hasPermission(role, "ops.read"),
    cost: hasPermission(role, "cost.read"),
    growth: hasPermission(role, "growth.read"),
    scenarios: hasPermission(role, "scenario.read"),
    imports: Object.entries(IMPORT_TEMPLATES)
      .filter(([, template]) => hasPermission(role, template.readPermission))
      .map(([sourceType]) => sourceType)
  };
}

async function loadSpendSection(client, tenantId) {
  const summary = await client.query(
    `SELECT
       (SELECT count(*)::int FROM vendors WHERE tenant_id=$1 AND status='active') AS "activeVendors",
       (SELECT count(*)::int FROM purchase_orders WHERE tenant_id=$1 AND status='open') AS "openPurchaseOrders",
       (SELECT count(*)::int FROM invoices WHERE tenant_id=$1 AND status='submitted') AS "submittedInvoices",
       (SELECT count(*)::int FROM reconciliation_exceptions WHERE tenant_id=$1 AND review_status='open') AS "openInvoiceExceptions"`,
    [tenantId]
  );
  const exposure = await client.query(
    `SELECT r.currency,count(*)::int AS "exceptionCount",
            sum(e.exposure_value)::text AS "detectedExposure"
       FROM reconciliation_exceptions e
       JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
      WHERE e.tenant_id=$1 AND e.review_status='open' AND e.exposure_value IS NOT NULL
      GROUP BY r.currency ORDER BY r.currency`,
    [tenantId]
  );
  const exceptions = await client.query(
    `SELECT e.id,e.code,e.severity,e.exposure_value::text AS "detectedExposure",
            r.currency,i.invoice_number AS "invoiceNumber",
            v.name AS "vendorName",e.created_at AS "createdAt"
       FROM reconciliation_exceptions e
       JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
       JOIN invoices i ON i.tenant_id=r.tenant_id AND i.id=r.invoice_id
       JOIN vendors v ON v.tenant_id=i.tenant_id AND v.id=i.vendor_id
      WHERE e.tenant_id=$1 AND e.review_status='open'
      ORDER BY CASE e.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1
                               WHEN 'medium' THEN 2 ELSE 3 END,e.created_at DESC
      LIMIT 5`,
    [tenantId]
  );
  return { summary:summary.rows[0],exposureByCurrency:exposure.rows,latestExceptions:exceptions.rows };
}

async function loadOperationsSection(client, tenantId) {
  const summary = await client.query(
    `SELECT
       (SELECT count(*)::int FROM operational_events WHERE tenant_id=$1) AS "eventCount",
       (SELECT count(*)::int FROM operational_exceptions WHERE tenant_id=$1 AND status='open') AS "openExceptionCount",
       (SELECT count(*)::int FROM operational_exceptions WHERE tenant_id=$1 AND status='open' AND severity='critical') AS "criticalExceptionCount"`,
    [tenantId]
  );
  const severity = await client.query(
    `SELECT severity,count(*)::int AS count FROM operational_exceptions
      WHERE tenant_id=$1 AND status='open'
      GROUP BY severity
      ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1
                             WHEN 'medium' THEN 2 ELSE 3 END`,
    [tenantId]
  );
  const latest = await client.query(
    `SELECT e.id,e.entity_type AS "entityType",e.entity_id AS "entityId",
            e.code,e.severity,e.priority_score AS "priorityScore",
            v.event_type AS "eventType",v.event_timestamp AS "eventTimestamp",
            e.created_at AS "createdAt"
       FROM operational_exceptions e
       JOIN operational_events v ON v.tenant_id=e.tenant_id AND v.id=e.event_id
      WHERE e.tenant_id=$1 AND e.status='open'
      ORDER BY e.priority_score DESC,e.created_at DESC LIMIT 5`,
    [tenantId]
  );
  return { summary:summary.rows[0],openBySeverity:severity.rows,latestExceptions:latest.rows };
}

async function loadCostSection(client, tenantId) {
  const summary = await client.query(
    `SELECT
       (SELECT count(*)::int FROM cost_activities WHERE tenant_id=$1) AS "activityCount",
       (SELECT count(*)::int FROM cost_activities WHERE tenant_id=$1 AND status='completed') AS "completedActivityCount",
       (SELECT count(*)::int FROM cost_records WHERE tenant_id=$1) AS "costRecordCount",
       (SELECT count(*)::int FROM cost_metric_runs WHERE tenant_id=$1) AS "snapshotCount"`,
    [tenantId]
  );
  const snapshots = await client.query(
    `SELECT id,activity_type AS "activityType",city,
            period_start AS "periodStart",period_end AS "periodEnd",currency,
            total_attributable_cost::text AS "totalAttributableCost",
            completed_activity_count AS "completedActivityCount",
            cost_per_completed_activity::text AS "costPerCompletedActivity",
            cost_variance::text AS "costVariance",formula_version AS "formulaVersion",
            created_at AS "createdAt"
       FROM cost_metric_runs WHERE tenant_id=$1
       ORDER BY created_at DESC LIMIT 4`,
    [tenantId]
  );
  return { summary:summary.rows[0],latestSnapshots:snapshots.rows };
}

async function loadGrowthSection(client, tenantId) {
  const summary = await client.query(
    `SELECT
       (SELECT count(*)::int FROM marketing_campaigns WHERE tenant_id=$1) AS "campaignCount",
       (SELECT count(*)::int FROM marketing_spend WHERE tenant_id=$1) AS "spendRecordCount",
       (SELECT count(*)::int FROM customer_acquisitions WHERE tenant_id=$1) AS "acquisitionEventCount",
       (SELECT count(*)::int FROM growth_metric_runs WHERE tenant_id=$1) AS "snapshotCount"`,
    [tenantId]
  );
  const snapshots = await client.query(
    `SELECT r.id,r.campaign_id AS "campaignId",c.name AS "campaignName",
            ch.name AS "channelName",r.acquisition_period_start AS "periodStart",
            r.acquisition_period_end AS "periodEnd",r.contribution_month AS "contributionMonth",
            r.currency,r.attributed_spend::text AS "attributedSpend",
            r.acquired_customer_equivalents::text AS "acquiredCustomerEquivalents",
            r.customer_acquisition_cost::text AS "customerAcquisitionCost",
            r.monthly_contribution_per_active_customer::text AS "contributionPerActiveCustomer",
            r.cac_payback_months::text AS "cacPaybackMonths",
            r.recorded_retention_rate::text AS "recordedRetentionRate",
            r.monthly_economics_coverage_rate::text AS "economicsCoverageRate",
            r.formula_version AS "formulaVersion",r.created_at AS "createdAt"
       FROM growth_metric_runs r
       JOIN marketing_campaigns c ON c.tenant_id=r.tenant_id AND c.id=r.campaign_id
       LEFT JOIN marketing_channels ch ON ch.tenant_id=c.tenant_id AND ch.id=c.channel_id
      WHERE r.tenant_id=$1 ORDER BY r.created_at DESC LIMIT 4`,
    [tenantId]
  );
  return { summary:summary.rows[0],latestSnapshots:snapshots.rows };
}

async function loadScenarioSection(client, tenantId) {
  const summary = await client.query(
    "SELECT count(*)::int AS \"runCount\" FROM scenario_runs WHERE tenant_id=$1",
    [tenantId]
  );
  const runs = await client.query(
    `SELECT id,name,formula_version AS "formulaVersion",
            results #>> '{growth,currency}' AS "growthCurrency",
            results #>> '{growth,projected,customerAcquisitionCost}' AS "projectedCac",
            results #>> '{growth,projected,cacPaybackMonths}' AS "projectedPaybackMonths",
            results #>> '{cost,currency}' AS "costCurrency",
            results #>> '{cost,projectedTotalAttributableCost}' AS "projectedTotalCost",
            created_at AS "createdAt"
       FROM scenario_runs WHERE tenant_id=$1
       ORDER BY created_at DESC LIMIT 4`,
    [tenantId]
  );
  return { summary:summary.rows[0],latestRuns:runs.rows };
}

async function loadImportsSection(client, tenantId, sourceTypes) {
  if (!sourceTypes.length) {
    return { summary:{totalBatches:0,readyCount:0,needsReviewCount:0,committedCount:0},latestBatches:[] };
  }
  const summary = await client.query(
    `SELECT count(*)::int AS "totalBatches",
            count(*) FILTER (WHERE status='ready')::int AS "readyCount",
            count(*) FILTER (WHERE status='needs_review')::int AS "needsReviewCount",
            count(*) FILTER (WHERE status='committed')::int AS "committedCount"
       FROM import_batches WHERE tenant_id=$1 AND source_type=ANY($2::varchar[])`,
    [tenantId,sourceTypes]
  );
  const latest = await client.query(
    `SELECT id,source_type AS "sourceType",file_name AS "fileName",
            status,row_count AS "rowCount",valid_row_count AS "validRowCount",
            invalid_row_count AS "invalidRowCount",committed_row_count AS "committedRowCount",
            created_at AS "createdAt",committed_at AS "committedAt"
       FROM import_batches WHERE tenant_id=$1 AND source_type=ANY($2::varchar[])
       ORDER BY created_at DESC LIMIT 5`,
    [tenantId,sourceTypes]
  );
  return { summary:summary.rows[0],latestBatches:latest.rows };
}

export async function getExecutiveOverview(client,{tenantId,role}) {
  const access=getOverviewSectionsForRole(role),sections={};
  if(access.spend) sections.spend=await loadSpendSection(client,tenantId);
  if(access.operations) sections.operations=await loadOperationsSection(client,tenantId);
  if(access.cost) sections.cost=await loadCostSection(client,tenantId);
  if(access.growth) sections.growth=await loadGrowthSection(client,tenantId);
  if(access.scenarios) sections.scenarios=await loadScenarioSection(client,tenantId);
  if(access.imports.length) sections.imports=await loadImportsSection(client,tenantId,access.imports);
  return {generatedAt:new Date().toISOString(),sections};
}
