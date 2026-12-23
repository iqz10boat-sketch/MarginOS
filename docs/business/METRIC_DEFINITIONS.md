# Business Metric Definitions — Initial Register

This register describes the first implemented metric families. A metric is not production-ready until its input lineage, population, period, currency, exclusions and calculation version are defined and validated with an authorised business owner.

## SpendGuard

| Metric | Definition | Status |
|---|---|---|
| Invoice line amount | Quantity × invoice unit rate | Used for invoice subtotal validation |
| Rate variance | Invoice unit rate − PO unit rate | Compared against the PO baseline |
| Rate exposure | Invoiced quantity × absolute rate difference | Recorded as exception evidence |
| Accepted quantity available | Sum accepted GRN quantity − quantity billed on other non-void invoices | Initial implementation; repeated PO-line splitting in a single invoice requires additional aggregation tests |
| Quantity exposure | Excess invoiced quantity × PO unit rate | Implemented |
| Detected exposure | Sum of exposure values on exceptions for a reconciliation run | Detected amount for review only; not confirmed loss, fraud or savings |

Currency mismatch is flagged. No FX conversion or FX-rate source is implemented. A reconciliation never authorises invoice approval or payment.

## Cost Intelligence

| Metric | Definition | Status |
|---|---|---|
| Cost per completed activity | Selected direct cost + selected shared cost pool / completed activities in the selected period | Saved immutable metric snapshot |
| Cost variance | Actual attributable cost − matched planned budget | Saved where a matching budget exists |

The current shared-cost allocation basis is `completed_activities`. Failed, cancelled and in-progress activity rows do not enter the denominator. Only exact currency matches are included; foreign-currency rows are disclosed separately. No FX conversion or causal cost attribution is implemented.

## OpsRadar

| Metric / rule | Definition | Status |
|---|---|---|
| Operational exception priority | Deterministic priority score derived from configured rule evidence | Saved with exception and evidence |
| Failure / delay / SLA / idle findings | Registered event patterns with explicit thresholds and event evidence | Deterministic first ruleset; not predictive |

A priority score is a review-ordering aid, not a probability of failure or financial impact. Human review determines resolution.

## GrowthPayback

| Metric | Definition | Status |
|---|---|---|
| CAC | Selected-currency campaign spend in the acquisition window / attributed customer equivalents | Saved cohort metric snapshot |
| Monthly contribution | Subscription revenue − configured variable costs, weighted by attribution | Saved cohort metric snapshot |
| Contribution per active customer | Weighted monthly contribution / active matching-currency customer equivalents | Saved |
| Recorded retention | Active / (active + cancelled known matching-currency customer equivalents) | Single-month status ratio; not a longitudinal retention curve |
| Economics coverage | Known matching-currency economics / acquired equivalents | Saved |
| CAC payback | CAC / monthly contribution per active customer, when contribution is positive | Saved where defined |

Attribution weights are supplied by the caller. Touchpoint history is not collected and the system does not infer causal attribution. Selected-currency matching only; no FX conversion. Separate acquisition events are not deduplicated by customer-key hash in this slice.

## Scenario Lab

Scenario deltas are computed from immutable GrowthPayback and optional Cost Intelligence metric snapshots with explicit, bounded percentage and percentage-point assumptions. Results preserve source IDs, formula versions, currencies and assumptions. They are deterministic what-if simulations, not forecasts, causal estimates or realised savings.

## Evidence Copilot

Evidence Copilot retrieves existing records through a fixed read-only query registry. It reports record counts and returns source references; it does not introduce new financial metrics, aggregate unlike currencies, calculate forecasts or infer causality.
