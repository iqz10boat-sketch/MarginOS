import { badRequest, forbidden } from "../lib/errors.js";
import { writeAudit } from "../lib/audit.js";
import { hasPermission } from "../middleware/permissions.js";

const definitions = {
  open_operations_exceptions: {
    requiredPermission: "ops.read",
    label: "Open operational exceptions",
    async run(client, filters) {
      const rows = await client.query(
        "SELECT id,event_id,code,severity,priority_score,entity_type,entity_id,recommendation,created_at FROM operational_exceptions WHERE status='open' AND ($1::text IS NULL OR severity=$1) ORDER BY priority_score DESC,created_at DESC LIMIT $2",
        [filters.severity ?? null, filters.limit]
      );
      return { rows: rows.rows, citations: rows.rows.map(row => ({ type: "operational_exception", id: row.id, eventId: row.event_id, label: row.code + " · " + row.entity_type + " " + row.entity_id })) };
    }
  },
  growth_metrics: {
    requiredPermission: "growth.read",
    label: "Growth cohort metrics",
    async run(client, filters) {
      const rows = await client.query(
        "SELECT r.id,c.name AS campaign_name,r.acquisition_period_start,r.acquisition_period_end,r.contribution_month,r.currency,r.attributed_spend::text,r.acquired_customer_equivalents::text,r.customer_acquisition_cost::text,r.monthly_contribution_per_active_customer::text,r.cac_payback_months::text,r.recorded_retention_rate::text,r.monthly_economics_coverage_rate::text FROM growth_metric_runs r JOIN marketing_campaigns c ON c.tenant_id=r.tenant_id AND c.id=r.campaign_id WHERE ($1::text IS NULL OR r.currency=$1) ORDER BY r.created_at DESC LIMIT $2",
        [filters.currency ?? null, filters.limit]
      );
      return { rows: rows.rows, citations: rows.rows.map(row => ({ type: "growth_metric_run", id: row.id, label: row.campaign_name + " · " + row.currency + " · CAC " + (row.customer_acquisition_cost ?? "unavailable") })) };
    }
  },
  cost_metrics: {
    requiredPermission: "cost.read",
    label: "Cost Intelligence metric runs",
    async run(client, filters) {
      const rows = await client.query(
        "SELECT id,activity_type,city,period_start,period_end,currency,total_attributable_cost::text,completed_activity_count,cost_per_completed_activity::text,cost_variance::text,formula_version FROM cost_metric_runs WHERE ($1::text IS NULL OR currency=$1) ORDER BY created_at DESC LIMIT $2",
        [filters.currency ?? null, filters.limit]
      );
      return { rows: rows.rows, citations: rows.rows.map(row => ({ type: "cost_metric_run", id: row.id, label: row.activity_type + " · " + row.currency + " · unit cost " + (row.cost_per_completed_activity ?? "unavailable") })) };
    }
  },
  saved_scenarios: {
    requiredPermission: "scenario.read",
    label: "Saved what-if scenarios",
    async run(client, filters) {
      const rows = await client.query(
        "SELECT id,name,formula_version,assumptions,results->'growth'->'projected'->>'customerAcquisitionCost' AS projected_cac,results->'growth'->'projected'->>'monthlyContribution' AS projected_monthly_contribution,created_at FROM scenario_runs ORDER BY created_at DESC LIMIT $1",
        [filters.limit]
      );
      return { rows: rows.rows, citations: rows.rows.map(row => ({ type: "scenario_run", id: row.id, label: row.name + " · " + row.formula_version })) };
    }
  },
  saved_reports: {
    requiredPermission: "reports.read",
    label: "Saved report snapshots",
    async run(client, filters) {
      const rows = await client.query(
        "SELECT id,report_type,name,formula_version,created_at FROM report_runs ORDER BY created_at DESC LIMIT $1",
        [filters.limit]
      );
      return { rows: rows.rows, citations: rows.rows.map(row => ({ type: "report_run", id: row.id, label: row.name + " · " + row.report_type })) };
    }
  }
};

export function classifyEvidenceQuestion(question) {
  const value = String(question ?? "").toLowerCase();
  if (/exception|failure|sla|operations|ops radar|operational/.test(value)) return "open_operations_exceptions";
  if (/growth|cac|customer acquisition|campaign|retention|payback/.test(value)) return "growth_metrics";
  if (/cost|unit economics|cost per|completed activit/.test(value)) return "cost_metrics";
  if (/scenario|what if|sensitivity/.test(value)) return "saved_scenarios";
  if (/report|workspace summary|finance summary/.test(value)) return "saved_reports";
  throw badRequest("Question is outside the supported evidence registry", {
    supported: ["open exceptions or SLA failures", "growth cohorts, CAC or payback", "cost per completed activity", "saved what-if scenarios", "saved reports"]
  });
}

export async function answerEvidenceQuestion(client, { tenantId, actorId, requestId, question, filters, role }) {
  const toolKey = classifyEvidenceQuestion(question);
  const definition = definitions[toolKey];
  if (!hasPermission(role, definition.requiredPermission)) throw forbidden("Your role cannot read the evidence required for this question");
  const output = await definition.run(client, filters);
  const count = output.rows.length;
  const summary = count
    ? "Found " + count + " " + definition.label.toLowerCase() + " record(s) in this workspace. The answer is grounded in the cited saved source records."
    : "No " + definition.label.toLowerCase() + " records were found in this workspace.";
  const answer = {
    question, tool: toolKey, label: definition.label, summary,
    results: output.rows, citations: output.citations,
    limitations: [
      "This release uses a fixed query registry; it does not invoke an LLM or generate unrestricted SQL.",
      "Results reflect records currently present in this MarginOS workspace, not external systems.",
      "Metric/source limitations (including attribution and currency exclusions) carry through from the cited records."
    ]
  };
  await writeAudit(client, { tenantId, actorId, action: "copilot.evidence_queried", resourceType: "evidence_query", requestId, metadata: { tool: toolKey, resultCount: count } });
  return answer;
}
