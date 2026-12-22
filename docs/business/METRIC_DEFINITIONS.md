# Business Metric Definitions — Initial Register

This register separates implemented reconciliation arithmetic from future metrics. A metric is not production-ready until its input lineage, population, period, currency, exclusions and calculation version are defined.

## SpendGuard

| Metric | Definition | Status |
|---|---|---|
| Invoice line amount | Quantity × invoice unit rate | Used for invoice subtotal validation |
| Rate variance | Invoice unit rate − PO unit rate | Implemented as absolute rate comparison |
| Rate exposure | Invoiced quantity × absolute rate difference | Implemented for exception evidence |
| Accepted quantity available | Sum accepted GRN quantity − quantity billed on other non-void invoices | Initial implementation; repeated PO-line splitting in a single invoice needs additional aggregation tests |
| Quantity exposure | Excess invoiced quantity × PO unit rate | Implemented |
| Detected exposure | Sum of exposure values on exceptions for a reconciliation run | Display as detected exposure only; it is not confirmed loss, fraud or savings |

Currency mismatch is flagged. No currency conversion or FX-rate source is implemented.

## Cost Intelligence — planned

Cost per completed delivery = attributable delivery expense / successfully completed deliveries.

The denominator is completed deliveries, not all attempted trips. The numerator must define cost categories, allocations, period, currency and treatment of failed attempts.

Cost variance = actual attributable cost − planned attributable cost.

No cost metric is implemented yet.

## GrowthPayback — planned

CAC = attributed acquisition expenditure / acquired customers under the selected attribution policy.

Monthly contribution per customer = subscription revenue − configured attributable variable costs.

CAC payback period = CAC / monthly contribution, when monthly contribution is positive and the cohort/time assumptions are valid.

No acquisition, cohort or payback metric is implemented yet.

## Scenario Lab — planned

Scenario deltas must be computed from an immutable baseline and explicit input changes. Outputs are estimates, not realised savings, and must display assumptions and constraints.
