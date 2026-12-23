const templates = [
  {
    id: "spend_exceptions",
    title: "Invoice reconciliation exceptions",
    label: "Open invoice exceptions",
    description: "Find open invoice, purchase-order, receipt and rate-variance exceptions for human review.",
    example: "Show open invoice reconciliation exceptions",
    permission: "spend.read",
    href: "/spendguard"
  },
  {
    id: "operations_exceptions",
    title: "Operational exceptions",
    label: "Open operational exceptions",
    description: "Inspect open operational failures, delays, SLA breaches and their priority evidence.",
    example: "Show open operational exceptions and highest priorities",
    permission: "ops.read",
    href: "/opsradar"
  },
  {
    id: "cost_metrics",
    title: "Cost Intelligence snapshots",
    label: "Recent cost per completed activity",
    description: "Review saved unit-cost snapshots with their period, activity, city, currency and formula version.",
    example: "Show recent cost per completed activity",
    permission: "cost.read",
    href: "/cost-intelligence"
  },
  {
    id: "growth_metrics",
    title: "GrowthPayback snapshots",
    label: "Recent CAC and payback",
    description: "Review saved campaign acquisition cost, contribution, recorded retention and payback snapshots.",
    example: "Show recent campaign CAC and payback",
    permission: "growth.read",
    href: "/growth-payback"
  },
  {
    id: "scenario_runs",
    title: "Scenario Lab runs",
    label: "Recent saved scenarios",
    description: "Inspect immutable what-if runs and the growth and cost baselines used.",
    example: "List recent saved scenarios",
    permission: "scenario.read",
    href: "/scenario-lab"
  }
];

export const COPILOT_TEMPLATES = Object.freeze(templates.map(item => Object.freeze(item)));

export function classifyQuestion(question) {
  if (typeof question !== "string") return null;
  const value = question.trim().toLowerCase();
  if (!value) return null;
  if (/\\b(select|insert|update|delete|drop|alter|truncate|create|grant|revoke|execute|approve|pay|resolve|close|archive)\\b/.test(value)) return null;

  if (/\b(overview|workspace summary|business summary|overall performance|overall health|dashboard summary)\b/.test(value)) {
    return "overview";
  }
  if (/\b(scenario|what[ -]?if|simulation|simulations)\b/.test(value)) {
    return "scenario_runs";
  }
  if (/\b(invoice|vendor|purchase order|\bpo\b|\bgrn\b|reconcil\w*|rate variance|spendguard)\b/.test(value)) {
    return "spend_exceptions";
  }
  if (/\b(operational|ops ?radar|\bsla\b|delay|delayed|vehicle idle|task fail\w*|delivery fail\w*|operating exception)\b/.test(value)) {
    return "operations_exceptions";
  }
  if (/\b(cost intelligence|cost per|unit cost|operating cost|activity cost|completed activit\w*|budget variance)\b/.test(value)) {
    return "cost_metrics";
  }
  if (/\b(growthpayback|\bcac\b|acquisition|campaign|payback|retention|contribution)\b/.test(value)) {
    return "growth_metrics";
  }
  return null;
}

export function getCopilotCapabilities(role, hasPermission) {
  const available = COPILOT_TEMPLATES.filter(item => hasPermission(role, item.permission));
  return {
    method: "registered-read-only-query",
    modelConnected: false,
    capabilities: [
      ...(available.length ? [{
        id: "overview",
        title: "Workspace evidence overview",
        label: "Workspace overview",
        description: "Summarise the latest records across the domains your role can read.",
        example: "Give me an overview",
        permission: "any-readable-domain",
        href: "/"
      }] : []),
      ...available
    ]
  };
}
