import { writeAudit } from "../lib/audit.js";
import { badRequest, forbidden } from "../lib/errors.js";
import { hasPermission } from "../middleware/permissions.js";
import { classifyQuestion, COPILOT_TEMPLATES, getCopilotCapabilities } from "./copilot-engine.js";

const LIMIT = 10;
const EXCEPTION_LIMIT = 20;

function countValue(result) {
  return Number(result.rows[0]?.total ?? 0);
}

async function loadSpendExceptions(client, tenantId) {
  const count = await client.query(
    "SELECT count(*)::int AS total FROM reconciliation_exceptions WHERE tenant_id=$1 AND review_status='open'",
    [tenantId]
  );
  const rows = await client.query(
    `SELECT e.id,e.code,e.severity,e.expected_value AS "expectedValue",
            e.actual_value AS "actualValue",e.difference_value AS "differenceValue",
            e.exposure_value::text AS "exceptionExposure",e.review_status AS "reviewStatus",
            e.created_at AS "createdAt",r.id AS "runId",r.currency,r.status AS "runStatus",
            i.id AS "invoiceId",i.invoice_number AS "invoiceNumber",i.invoice_date AS "invoiceDate",
            v.id AS "vendorId",v.name AS "vendorName"
       FROM reconciliation_exceptions e
       JOIN reconciliation_runs r ON r.tenant_id=e.tenant_id AND r.id=e.run_id
       JOIN invoices i ON i.tenant_id=r.tenant_id AND i.id=r.invoice_id
       JOIN vendors v ON v.tenant_id=i.tenant_id AND v.id=i.vendor_id
      WHERE e.tenant_id=$1 AND e.review_status='open'
      ORDER BY CASE e.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1
                               WHEN 'medium' THEN 2 ELSE 3 END,
               e.created_at DESC
      LIMIT $2`,
    [tenantId, EXCEPTION_LIMIT]
  );
  return { total: countValue(count), items: rows.rows };
}

async function loadOperationsExceptions(client, tenantId) {
  const count = await client.query(
    "SELECT count(*)::int AS total FROM operational_exceptions WHERE tenant_id=$1 AND status='open'",
    [tenantId]
  );
  const rows = await client.query(
    `SELECT e.id,e.code,e.severity,e.priority_score AS "priorityScore",
            e.entity_type AS "entityType",e.entity_id AS "entityId",
            e.recommendation,e.status,e.created_at AS "createdAt",
            ev.event_type AS "eventType",ev.event_timestamp AS "eventTimestamp",
            ev.source_system AS "sourceSystem",ev.source_event_id AS "sourceEventId"
       FROM operational_exceptions e
       JOIN operational_events ev ON ev.tenant_id=e.tenant_id AND ev.id=e.event_id
      WHERE e.tenant_id=$1 AND e.status='open'
      ORDER BY e.priority_score DESC,e.created_at DESC
      LIMIT $2`,
    [tenantId, EXCEPTION_LIMIT]
  );
  return { total: countValue(count), items: rows.rows };
}

async function loadCostMetrics(client, tenantId) {
  const count = await client.query(
    "SELECT count(*)::int AS total FROM cost_metric_runs WHERE tenant_id=$1",
    [tenantId]
  );
  const rows = await client.query(
    `SELECT id,city,activity_type AS "activityType",
            period_start AS "periodStart",period_end AS "periodEnd",currency,
            direct_cost::text AS "directCost",shared_cost::text AS "sharedCost",
            total_attributable_cost::text AS "totalAttributableCost",
            completed_activity_count AS "completedActivityCount",
            cost_per_completed_activity::text AS "costPerCompletedActivity",
            planned_cost::text AS "plannedCost",cost_variance::text AS "costVariance",
            foreign_currency_record_count AS "foreignCurrencyRecordCount",
            formula_version AS "formulaVersion",source_lineage AS "sourceLineage",
            created_at AS "createdAt"
       FROM cost_metric_runs
      WHERE tenant_id=$1
      ORDER BY created_at DESC LIMIT $2`,
    [tenantId, LIMIT]
  );
  return { total: countValue(count), items: rows.rows };
}

async function loadGrowthMetrics(client, tenantId) {
  const count = await client.query(
    "SELECT count(*)::int AS total FROM growth_metric_runs WHERE tenant_id=$1",
    [tenantId]
  );
  const rows = await client.query(
    `SELECT r.id,r.campaign_id AS "campaignId",c.name AS "campaignName",
            ch.name AS "channelName",
            r.acquisition_period_start AS "acquisitionPeriodStart",
            r.acquisition_period_end AS "acquisitionPeriodEnd",
            r.contribution_month AS "contributionMonth",r.currency,
            r.attribution_method AS "attributionMethod",
            r.attributed_spend::text AS "attributedSpend",
            r.acquired_customer_equivalents::text AS "acquiredCustomerEquivalents",
            r.customer_acquisition_cost::text AS "customerAcquisitionCost",
            r.monthly_contribution_per_active_customer::text AS "monthlyContributionPerActiveCustomer",
            r.cac_payback_months::text AS "cacPaybackMonths",
            r.recorded_retention_rate::text AS "recordedRetentionRate",
            r.monthly_economics_coverage_rate::text AS "economicsCoverageRate",
            r.formula_version AS "formulaVersion",r.source_lineage AS "sourceLineage",
            r.created_at AS "createdAt"
       FROM growth_metric_runs r
       JOIN marketing_campaigns c ON c.tenant_id=r.tenant_id AND c.id=r.campaign_id
       LEFT JOIN marketing_channels ch ON ch.tenant_id=c.tenant_id AND ch.id=c.channel_id
      WHERE r.tenant_id=$1
      ORDER BY r.created_at DESC LIMIT $2`,
    [tenantId, LIMIT]
  );
  return { total: countValue(count), items: rows.rows };
}

async function loadScenarioRuns(client, tenantId) {
  const count = await client.query(
    "SELECT count(*)::int AS total FROM scenario_runs WHERE tenant_id=$1",
    [tenantId]
  );
  const rows = await client.query(
    `SELECT id,name,formula_version AS "formulaVersion",
            growth_metric_run_id AS "growthMetricRunId",
            cost_metric_run_id AS "costMetricRunId",
            results #>> '{growth,currency}' AS "growthCurrency",
            results #>> '{growth,projected,customerAcquisitionCost}' AS "projectedCac",
            results #>> '{growth,projected,cacPaybackMonths}' AS "projectedPaybackMonths",
            results #>> '{cost,currency}' AS "costCurrency",
            results #>> '{cost,projectedTotalAttributableCost}' AS "projectedTotalCost",
            created_at AS "createdAt"
       FROM scenario_runs
      WHERE tenant_id=$1
      ORDER BY created_at DESC LIMIT $2`,
    [tenantId, LIMIT]
  );
  return { total: countValue(count), items: rows.rows };
}

const loaders = {
  spend_exceptions: loadSpendExceptions,
  operations_exceptions: loadOperationsExceptions,
  cost_metrics: loadCostMetrics,
  growth_metrics: loadGrowthMetrics,
  scenario_runs: loadScenarioRuns
};

function sectionFor(template, result) {
  const labels = {
    spend_exceptions: result.total === 1 ? "1 open invoice exception" : result.total + " open invoice exceptions",
    operations_exceptions: result.total === 1 ? "1 open operational exception" : result.total + " open operational exceptions",
    cost_metrics: result.total === 1 ? "1 saved cost snapshot" : result.total + " saved cost snapshots",
    growth_metrics: result.total === 1 ? "1 saved GrowthPayback snapshot" : result.total + " saved GrowthPayback snapshots",
    scenario_runs: result.total === 1 ? "1 saved scenario" : result.total + " saved scenarios"
  };
  return {
    id: template.id,
    title: template.title,
    href: template.href,
    total: result.total,
    shown: result.items.length,
    label: labels[template.id],
    items: result.items
  };
}

function buildEvidence(sections) {
  const evidence = [];
  for (const section of sections) {
    for (const item of section.items) {
      const id = item.id;
      let label = id;
      if (section.id === "spend_exceptions") label = `${item.vendorName} · Invoice ${item.invoiceNumber} · ${item.code}`;
      else if (section.id === "operations_exceptions") label = `${item.entityType} ${item.entityId} · ${item.code}`;
      else if (section.id === "cost_metrics") label = `${item.activityType} · ${item.city || "All cities"} · ${item.periodStart}–${item.periodEnd}`;
      else if (section.id === "growth_metrics") label = `${item.campaignName} · ${item.acquisitionPeriodStart}–${item.acquisitionPeriodEnd}`;
      else if (section.id === "scenario_runs") label = item.name;
      evidence.push({
        id,
        sourceType: section.id,
        label,
        href: section.href,
        recordedAt: item.createdAt
      });
    }
  }
  return evidence;
}

function summarizeSection(section) {
  if (section.id === "spend_exceptions") {
    return `Found ${section.total} open invoice reconciliation exception(s). The list is ordered by severity and recency.`;
  }
  if (section.id === "operations_exceptions") {
    return `Found ${section.total} open operational exception(s), ordered by stored priority score and recency.`;
  }
  if (section.id === "cost_metrics") {
    return `Found ${section.total} saved Cost Intelligence snapshot(s). Each row keeps its own period, activity, city and currency.`;
  }
  if (section.id === "growth_metrics") {
    return `Found ${section.total} saved GrowthPayback snapshot(s). CAC, contribution, retention and payback are shown with each run's own currency and cohort period.`;
  }
  return `Found ${section.total} immutable Scenario Lab run(s). Growth and cost projections remain separately denominated.`;
}

function sectionForOverview(template, result) {
  return sectionFor(template, result);
}

export async function getCapabilities(role) {
  return getCopilotCapabilities(role, hasPermission);
}

export async function runCopilotQuestion(client, { tenantId, actorId, requestId, role, question }) {
  const intent = classifyQuestion(question);
  if (!intent) {
    throw badRequest(
      "I could not map that question to a registered evidence query. Try one of the supported examples.",
      getCapabilities(role).capabilities.map(item => ({ id: item.id, example: item.example }))
    );
  }

  let sections = [];
  let answer;
  let title;
  if (intent === "overview") {
    const templates = COPILOT_TEMPLATES.filter(item => hasPermission(role, item.permission));
    if (!templates.length) throw forbidden("Your role cannot read any MarginOS evidence domains");
    const results = [];
    for (const template of templates) {
      const loaded = await loaders[template.id](client, tenantId);
      results.push(sectionForOverview(template, { ...loaded, items: loaded.items.slice(0, 5) }));
    }
    sections = results;
    title = "Workspace evidence overview";
    answer = sections.map(summarizeSection).join(" ");
  } else {
    const template = COPILOT_TEMPLATES.find(item => item.id === intent);
    if (!template) throw badRequest("Unsupported query template");
    if (!hasPermission(role, template.permission)) throw forbidden("Your role cannot read this evidence domain");
    const loaded = await loaders[intent](client, tenantId);
    sections = [sectionFor(template, loaded)];
    title = template.title;
    answer = summarizeSection(sections[0]);
  }

  const evidence = buildEvidence(sections);
  const resultCount = sections.reduce((sum, section) => sum + section.total, 0);
  await writeAudit(client, {
    tenantId, actorId, requestId,
    action: "copilot.query_executed",
    resourceType: "copilot_query",
    metadata: {
      intent,
      questionLength: question.length,
      resultCount,
      evidenceCount: evidence.length,
      sourceDomains: sections.map(section => section.id)
    }
  });

  const limitations = [
    "This beta uses fixed, registered SQL queries selected by deterministic keyword routing. It does not execute user-supplied SQL or call a language model.",
    "Only currently stored records and saved metric snapshots are queried. Missing or unimported source data cannot be inferred.",
    "Numbers are returned from the source records and saved metric calculations; the Copilot does not create new financial calculations or causal explanations.",
    "Rows are tenant-scoped and filtered by the current user's domain read permissions. Evidence links open the relevant MarginOS module."
  ];

  return {
    question,
    intent,
    title,
    answer,
    method: "registered-read-only-query",
    modelConnected: false,
    generatedAt: new Date().toISOString(),
    sections,
    evidence,
    limitations
  };
}
