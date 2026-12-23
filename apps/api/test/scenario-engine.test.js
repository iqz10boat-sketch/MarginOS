import test from "node:test";
import assert from "node:assert/strict";
import { calculateScenario } from "../src/services/scenario-engine.js";

const growth = {
  currency: "INR",
  attributed_spend: "1000.00",
  acquired_customer_equivalents: "1.00000000",
  customer_acquisition_cost: "1000.0000",
  monthly_contribution_per_active_customer: "1000.0000",
  weighted_active_contribution: "1000.00",
  recorded_retention_rate: "100.0000",
  monthly_economics_coverage_rate: "100.0000"
};

test("Scenario Lab calculates deterministic growth and cost sensitivities", () => {
  const result = calculateScenario({
    growth,
    cost: {
      currency: "INR",
      total_attributable_cost: "500.00",
      completed_activity_count: 1,
      cost_per_completed_activity: "500.0000"
    },
    assumptions: {
      marketingSpendChangePct: 20,
      acquisitionVolumeChangePct: 50,
      contributionPerActiveChangePct: 10,
      retentionChangePp: 5,
      activityVolumeChangePct: 100,
      costPerActivityChangePct: -10
    }
  });
  assert.equal(result.growth.projected.attributedSpend, "1200.00");
  assert.equal(result.growth.projected.acquiredCustomerEquivalents, "1.50000000");
  assert.equal(result.growth.projected.customerAcquisitionCost, "800.0000");
  assert.equal(result.growth.projected.monthlyContributionPerActiveCustomer, "1100.0000");
  assert.equal(result.growth.projected.recordedRetentionRate, "100.0000");
  assert.equal(result.growth.projected.activeCustomerEquivalents, "1.50000000");
  assert.equal(result.growth.projected.monthlyContribution, "1650.00");
  assert.equal(result.growth.projected.cacPaybackMonths, "0.7273");
  assert.equal(result.growth.projected.monthlyContributionDelta, "650.00");
  assert.equal(result.cost.projectedCompletedActivityCount, "2.0000");
  assert.equal(result.cost.projectedCostPerCompletedActivity, "450.0000");
  assert.equal(result.cost.projectedTotalAttributableCost, "900.00");
  assert.equal(result.cost.totalAttributableCostDelta, "400.00");
});

test("Scenario Lab clamps retention and never fabricates missing baseline metrics", () => {
  const result = calculateScenario({
    growth: { ...growth, attributed_spend: null, customer_acquisition_cost: null,
      monthly_contribution_per_active_customer: null, recorded_retention_rate: null,
      monthly_economics_coverage_rate: null, weighted_active_contribution: null },
    assumptions: {
      marketingSpendChangePct: -100,
      acquisitionVolumeChangePct: 25,
      contributionPerActiveChangePct: 0,
      retentionChangePp: 10,
      activityVolumeChangePct: 0,
      costPerActivityChangePct: 0
    }
  });
  assert.equal(result.growth.projected.attributedSpend, null);
  assert.equal(result.growth.projected.customerAcquisitionCost, null);
  assert.equal(result.growth.projected.monthlyContribution, null);
  assert.equal(result.growth.projected.cacPaybackMonths, null);
  assert.equal(result.growth.projected.recordedRetentionRate, null);
});
