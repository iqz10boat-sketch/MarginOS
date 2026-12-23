import Decimal from "decimal.js";

const D = (value) => value === null || value === undefined ? null : new Decimal(value);
const pctFactor = (value) => new Decimal(1).plus(new Decimal(value).div(100));
const fixed = (value, places = 2) => value === null ? null : value.toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed(places);
const clampPercent = (value) => Decimal.max(0, Decimal.min(100, value));

export function calculateScenario({ growth, cost = null, assumptions }) {
  const growthCurrency = growth.currency;
  const baseSpend = D(growth.attributed_spend);
  const baseAcquisitions = D(growth.acquired_customer_equivalents) ?? new Decimal(0);
  const baseCac = D(growth.customer_acquisition_cost);
  const baseContributionPerActive = D(growth.monthly_contribution_per_active_customer);
  const baseActiveContribution = D(growth.weighted_active_contribution);
  const baseRetention = D(growth.recorded_retention_rate);
  const baseCoverage = D(growth.monthly_economics_coverage_rate);

  const projectedSpend = baseSpend === null ? null : baseSpend.times(pctFactor(assumptions.marketingSpendChangePct));
  const projectedAcquisitions = baseAcquisitions.times(pctFactor(assumptions.acquisitionVolumeChangePct));
  const projectedCac = projectedSpend !== null && projectedAcquisitions.gt(0)
    ? projectedSpend.div(projectedAcquisitions) : null;
  const projectedContributionPerActive = baseContributionPerActive === null
    ? null : baseContributionPerActive.times(pctFactor(assumptions.contributionPerActiveChangePct));
  const projectedRetention = baseRetention === null
    ? null : clampPercent(baseRetention.plus(assumptions.retentionChangePp));
  const projectedCoverage = baseCoverage;
  const projectedActiveEquivalents = projectedRetention !== null && projectedCoverage !== null
    ? projectedAcquisitions.times(projectedCoverage).div(100).times(projectedRetention).div(100) : null;
  const projectedMonthlyContribution = projectedActiveEquivalents !== null && projectedContributionPerActive !== null
    ? projectedActiveEquivalents.times(projectedContributionPerActive) : null;
  const projectedPayback = projectedCac !== null && projectedContributionPerActive !== null && projectedContributionPerActive.gt(0)
    ? projectedCac.div(projectedContributionPerActive) : null;
  const contributionDelta = projectedMonthlyContribution !== null && baseActiveContribution !== null
    ? projectedMonthlyContribution.minus(baseActiveContribution) : null;

  let costResult = null;
  if (cost) {
    const baseActivityCount = D(cost.completed_activity_count) ?? new Decimal(0);
    const baseUnitCost = D(cost.cost_per_completed_activity);
    const baseTotalCost = D(cost.total_attributable_cost);
    const projectedActivityCount = baseActivityCount.times(pctFactor(assumptions.activityVolumeChangePct));
    const projectedUnitCost = baseUnitCost === null ? null : baseUnitCost.times(pctFactor(assumptions.costPerActivityChangePct));
    const projectedTotalCost = projectedUnitCost === null ? null : projectedActivityCount.times(projectedUnitCost);
    costResult = {
      currency: cost.currency,
      baseCompletedActivityCount: fixed(baseActivityCount, 4),
      projectedCompletedActivityCount: fixed(projectedActivityCount, 4),
      baseCostPerCompletedActivity: fixed(baseUnitCost, 4),
      projectedCostPerCompletedActivity: fixed(projectedUnitCost, 4),
      baseTotalAttributableCost: fixed(baseTotalCost, 2),
      projectedTotalAttributableCost: fixed(projectedTotalCost, 2),
      totalAttributableCostDelta: fixed(projectedTotalCost !== null && baseTotalCost !== null ? projectedTotalCost.minus(baseTotalCost) : null, 2),
      assumptions: {
        activityVolumeChangePct: assumptions.activityVolumeChangePct,
        costPerActivityChangePct: assumptions.costPerActivityChangePct
      }
    };
  }

  return {
    formulaVersion: "marginos-scenario-v1",
    growth: {
      currency: growthCurrency,
      baseline: {
        attributedSpend: fixed(baseSpend, 2),
        acquiredCustomerEquivalents: fixed(baseAcquisitions, 8),
        customerAcquisitionCost: fixed(baseCac, 4),
        cacPaybackMonths: fixed(baseCac !== null && baseContributionPerActive !== null && baseContributionPerActive.gt(0) ? baseCac.div(baseContributionPerActive) : null, 4),
        monthlyContributionPerActiveCustomer: fixed(baseContributionPerActive, 4),
        weightedActiveContribution: fixed(baseActiveContribution, 2),
        recordedRetentionRate: fixed(baseRetention, 4),
        economicsCoverageRate: fixed(baseCoverage, 4)
      },
      projected: {
        attributedSpend: fixed(projectedSpend, 2),
        acquiredCustomerEquivalents: fixed(projectedAcquisitions, 8),
        customerAcquisitionCost: fixed(projectedCac, 4),
        monthlyContributionPerActiveCustomer: fixed(projectedContributionPerActive, 4),
        recordedRetentionRate: fixed(projectedRetention, 4),
        economicsCoverageRate: fixed(projectedCoverage, 4),
        activeCustomerEquivalents: fixed(projectedActiveEquivalents, 8),
        monthlyContribution: fixed(projectedMonthlyContribution, 2),
        cacPaybackMonths: fixed(projectedPayback, 4),
        monthlyContributionDelta: fixed(contributionDelta, 2)
      }
    },
    cost: costResult,
    assumptions
  };
}
