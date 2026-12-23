import test from "node:test";
import assert from "node:assert/strict";
import { calculateScenario } from "../src/services/scenario-engine.js";

const assumptions = {
  marketingSpendChangePct: 10,
  acquisitionVolumeChangePct: 0,
  contributionPerActiveChangePct: 10,
  retentionChangePp: -10,
  activityVolumeChangePct: 20,
  costPerActivityChangePct: -10
};

test("scenario engine applies bounded assumptions to immutable growth and cost baselines", () => {
  const result = calculateScenario({
    growth: {
      currency: "INR",
      attributed_spend: "1000.00",
      acquired_customer_equivalents: "2.00000000",
      customer_acquisition_cost: "500.0000",
      monthly_contribution_per_active_customer: "600.0000",
      weighted_active_contribution: "600.00",
      recorded_retention_rate: "100.0000",
      monthly_economics_coverage_rate: "50.0000"
    },
    cost: {
      currency: "INR",
      completed_activity_count: 1,
      cost_per_completed_activity: "200.0000",
      total_attributable_cost: "200.00"
    },
    assumptions
  });
  assert.equal(result.formulaVersion, "marginos-scenario-v1");
  assert.equal(result.growth.baseline.cacPaybackMonths, "0.8333");
  assert.equal(result.growth.projected.attributedSpend, "1100.00");
  assert.equal(result.growth.projected.acquiredCustomerEquivalents, "2.00000000");
  assert.equal(result.growth.projected.customerAcquisitionCost, "550.0000");
  assert.equal(result.growth.projected.monthlyContributionPerActiveCustomer, "660.0000");
  assert.equal(result.growth.projected.recordedRetentionRate, "90.0000");
  assert.equal(result.growth.projected.monthlyContribution, "594.00");
  assert.equal(result.growth.projected.cacPaybackMonths, "0.8333");
  assert.equal(result.growth.projected.monthlyContributionDelta, "-6.00");
  assert.equal(result.cost.projectedCompletedActivityCount, "1.2000");
  assert.equal(result.cost.projectedCostPerCompletedActivity, "180.0000");
  assert.equal(result.cost.projectedTotalAttributableCost, "216.00");
  assert.equal(result.cost.totalAttributableCostDelta, "16.00");
});

test("scenario engine preserves unavailable denominators in a growth-only run", () => {
  const result = calculateScenario({
    growth: {
      currency: "INR",
      attributed_spend: null,
      acquired_customer_equivalents: "0.00000000",
      customer_acquisition_cost: null,
      monthly_contribution_per_active_customer: null,
      weighted_active_contribution: "0.00",
      recorded_retention_rate: null,
      monthly_economics_coverage_rate: null
    },
    cost: null,
    assumptions: { ...assumptions, marketingSpendChangePct: -100, acquisitionVolumeChangePct: -99 }
  });
  assert.equal(result.growth.projected.attributedSpend, null);
  assert.equal(result.growth.projected.customerAcquisitionCost, null);
  assert.equal(result.growth.projected.monthlyContribution, null);
  assert.equal(result.growth.projected.cacPaybackMonths, null);
  assert.equal(result.cost, null);
});

test("scenario engine clamps recorded retention to the supported 0–100 percent range", () => {
  const result = calculateScenario({
    growth: {
      currency: "INR",
      attributed_spend: "100.00",
      acquired_customer_equivalents: "1.00000000",
      customer_acquisition_cost: "100.0000",
      monthly_contribution_per_active_customer: "5.0000",
      weighted_active_contribution: "5.00",
      recorded_retention_rate: "95.0000",
      monthly_economics_coverage_rate: "100.0000"
    },
    assumptions: { ...assumptions, retentionChangePp: 25 }
  });
  assert.equal(result.growth.projected.recordedRetentionRate, "100.0000");
});
