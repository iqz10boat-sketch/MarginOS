import test from "node:test";
import assert from "node:assert/strict";
import {calculateGrowthMetrics} from "../src/services/growth-engine.js";
test("CAC, contribution, retention and coverage use distinct denominators",()=>{
 const result=calculateGrowthMetrics({
  campaignId:"c",acquisitionPeriodStart:"2026-12-01",acquisitionPeriodEnd:"2026-12-31",contributionMonth:"2027-01-01",
  currency:"INR",attributionMethod:"last_touch",
  spendRecords:[{id:"s1",currency:"INR",amount:"1000.00"},{id:"s2",currency:"USD",amount:"100.00"}],
  acquisitionRows:[1,2,3,4].map(i=>({acquisition_id:"a"+i,attribution_weight:"1.00000000"})),
  economicsRows:[
   {acquisition_id:"a1",economics_id:"e1",currency:"INR",status:"active",subscription_revenue:"2000.00",variable_costs:"1000.00",attribution_weight:"1.00000000"},
   {acquisition_id:"a2",economics_id:"e2",currency:"INR",status:"cancelled",subscription_revenue:"500.00",variable_costs:"600.00",attribution_weight:"1.00000000"},
   {acquisition_id:"a3",economics_id:null,attribution_weight:"1.00000000"},
   {acquisition_id:"a4",economics_id:"e4",currency:"USD",status:"active",subscription_revenue:"3000.00",variable_costs:"1000.00",attribution_weight:"1.00000000"}
  ]
 });
 assert.equal(result.attributedSpend,"1000.00");assert.equal(result.foreignCurrencySpendRecordCount,1);
 assert.equal(result.acquiredCustomerEquivalents,"4.00000000");assert.equal(result.customerAcquisitionCost,"250.0000");
 assert.equal(result.weightedMonthlyContribution,"900.00");assert.equal(result.activeCustomerEquivalents,"1.00000000");
 assert.equal(result.cancelledCustomerEquivalents,"1.00000000");assert.equal(result.missingEconomicsEquivalents,"1.00000000");
 assert.equal(result.foreignCurrencyEconomicsRecordCount,1);assert.equal(result.monthlyContributionPerActiveCustomer,"1000.0000");
 assert.equal(result.cacPaybackMonths,"0.2500");assert.equal(result.recordedRetentionRate,"50.0000");assert.equal(result.monthlyEconomicsCoverageRate,"50.0000");
});
test("payback is absent for negative contribution",()=>{
 const result=calculateGrowthMetrics({
  spendRecords:[{id:"s",currency:"INR",amount:"100.00"}],acquisitionRows:[{acquisition_id:"a",attribution_weight:"1.00000000"}],
  economicsRows:[{acquisition_id:"a",economics_id:"e",currency:"INR",status:"active",subscription_revenue:"10.00",variable_costs:"20.00",attribution_weight:"1.00000000"}],
  campaignId:"c",acquisitionPeriodStart:"2026-12-01",acquisitionPeriodEnd:"2026-12-31",contributionMonth:"2027-01-01",currency:"INR",attributionMethod:"manual"
 });
 assert.equal(result.monthlyContributionPerActiveCustomer,"-10.0000");assert.equal(result.cacPaybackMonths,null);
});
test("missing monthly economics are not silently counted as churn",()=>{
 const result=calculateGrowthMetrics({
  spendRecords:[],acquisitionRows:[{acquisition_id:"a1",attribution_weight:"1.00000000"},{acquisition_id:"a2",attribution_weight:"1.00000000"}],
  economicsRows:[
   {acquisition_id:"a1",economics_id:"e1",currency:"INR",status:"active",subscription_revenue:"100.00",variable_costs:"30.00",attribution_weight:"1.00000000"},
   {acquisition_id:"a2",economics_id:null,attribution_weight:"1.00000000"}
  ],
  campaignId:"c",acquisitionPeriodStart:"2026-12-01",acquisitionPeriodEnd:"2026-12-31",contributionMonth:"2027-01-01",currency:"INR",attributionMethod:"last_touch"
 });
 assert.equal(result.recordedRetentionRate,"100.0000");assert.equal(result.monthlyEconomicsCoverageRate,"50.0000");assert.equal(result.missingEconomicsEquivalents,"1.00000000");
});

test("fractional campaign attribution produces fractional CAC denominator",()=>{
 const result=calculateGrowthMetrics({
  spendRecords:[{id:"s",currency:"INR",amount:"200.00"}],
  acquisitionRows:[{acquisition_id:"a",attribution_weight:"0.50000000"}],
  economicsRows:[{acquisition_id:"a",economics_id:"e",currency:"INR",status:"active",
   subscription_revenue:"100.00",variable_costs:"40.00",attribution_weight:"0.50000000"}],
  campaignId:"c",acquisitionPeriodStart:"2026-12-01",acquisitionPeriodEnd:"2026-12-31",
  contributionMonth:"2027-01-01",currency:"INR",attributionMethod:"linear"
 });
 assert.equal(result.acquiredCustomerEquivalents,"0.50000000");
 assert.equal(result.customerAcquisitionCost,"400.0000");
 assert.equal(result.activeCustomerEquivalents,"0.50000000");
 assert.equal(result.monthlyContributionPerActiveCustomer,"60.0000");
 assert.equal(result.cacPaybackMonths,"6.6667");
 assert.equal(result.recordedRetentionRate,"100.0000");
 assert.equal(result.monthlyEconomicsCoverageRate,"100.0000");
});
test("empty cohorts return explicit null ratios rather than divide by zero",()=>{
 const result=calculateGrowthMetrics({
  spendRecords:[],acquisitionRows:[],economicsRows:[],
  campaignId:"c",acquisitionPeriodStart:"2026-12-01",acquisitionPeriodEnd:"2026-12-31",
  contributionMonth:"2027-01-01",currency:"INR",attributionMethod:"not_available"
 });
 assert.equal(result.status,"no_attributed_acquisitions");
 assert.equal(result.attributedSpend,null);
 assert.equal(result.customerAcquisitionCost,null);
 assert.equal(result.cacPaybackMonths,null);
 assert.equal(result.recordedRetentionRate,null);
 assert.equal(result.monthlyEconomicsCoverageRate,null);
});

test("CAC stays unavailable when no selected-currency spend exists",()=>{
 const result=calculateGrowthMetrics({
  spendRecords:[{id:"foreign",currency:"USD",amount:"125.00"}],
  acquisitionRows:[{acquisition_id:"a",attribution_weight:"1.00000000"}],
  economicsRows:[],
  campaignId:"c",acquisitionPeriodStart:"2026-12-01",acquisitionPeriodEnd:"2026-12-31",
  contributionMonth:"2027-01-01",currency:"INR",attributionMethod:"last_touch"
 });
 assert.equal(result.attributedSpend,null);
 assert.equal(result.foreignCurrencySpendRecordCount,1);
 assert.equal(result.customerAcquisitionCost,null);
});
