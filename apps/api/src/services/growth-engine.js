import Decimal from "decimal.js";

function sum(values) {
  return values.reduce((total,value)=>total.plus(value),new Decimal(0));
}
function fixed(value,places=2) {
  return new Decimal(value).toDecimalPlaces(places,Decimal.ROUND_HALF_UP).toFixed(places);
}

export function calculateGrowthMetrics(input) {
  const includedSpend=input.spendRecords.filter(row=>row.currency===input.currency);
  const excludedSpend=input.spendRecords.filter(row=>row.currency!==input.currency);
  const attributedSpend=sum(includedSpend.map(row=>row.amount));
  const acquired=sum(input.acquisitionRows.map(row=>row.attribution_weight));

  const missingRows=input.economicsRows.filter(row=>!row.economics_id);
  const observedRows=input.economicsRows.filter(row=>row.economics_id&&row.currency===input.currency);
  const foreignRows=input.economicsRows.filter(row=>row.economics_id&&row.currency!==input.currency);
  const activeRows=observedRows.filter(row=>row.status==="active");
  const cancelledRows=observedRows.filter(row=>row.status==="cancelled");
  const active=sum(activeRows.map(row=>row.attribution_weight));
  const cancelled=sum(cancelledRows.map(row=>row.attribution_weight));
  const missing=sum(missingRows.map(row=>row.attribution_weight));

  const contribution=row=>new Decimal(row.subscription_revenue).minus(row.variable_costs).times(row.attribution_weight);
  const weightedContribution=sum(observedRows.map(contribution));
  const activeContribution=sum(activeRows.map(contribution));

  const cac=acquired.gt(0)&&includedSpend.length>0?attributedSpend.div(acquired):null;
  const contributionPerActive=active.gt(0)?activeContribution.div(active):null;
  const payback=cac&&contributionPerActive&&contributionPerActive.gt(0)?cac.div(contributionPerActive):null;
  const known=active.plus(cancelled);
  const retention=known.gt(0)?active.div(known).times(100):null;
  const coverage=acquired.gt(0)?known.div(acquired).times(100):null;

  return {
    status:acquired.gt(0)?"calculated":"no_attributed_acquisitions",
    formulaVersion:"campaign-cohort-economics-v1",
    campaignId:input.campaignId,
    attributionMethod:input.attributionMethod,
    periods:{acquisitionStart:input.acquisitionPeriodStart,acquisitionEnd:input.acquisitionPeriodEnd,contributionMonth:input.contributionMonth},
    currency:input.currency,
    attributedSpend:includedSpend.length?fixed(attributedSpend):null,
    foreignCurrencySpendRecordCount:excludedSpend.length,
    acquiredCustomerEquivalents:fixed(acquired,8),
    customerAcquisitionCost:cac?fixed(cac,4):null,
    activeCustomerEquivalents:fixed(active,8),
    cancelledCustomerEquivalents:fixed(cancelled,8),
    missingEconomicsEquivalents:fixed(missing,8),
    foreignCurrencyEconomicsRecordCount:foreignRows.length,
    weightedMonthlyContribution:fixed(weightedContribution),
    weightedActiveContribution:fixed(activeContribution),
    monthlyContributionPerActiveCustomer:contributionPerActive?fixed(contributionPerActive,4):null,
    cacPaybackMonths:payback?fixed(payback,4):null,
    recordedRetentionRate:retention?fixed(retention,4):null,
    monthlyEconomicsCoverageRate:coverage?fixed(coverage,4):null,
    limitations:{
      attribution:"Attribution weights allocate credit by the selected policy; they do not prove that a channel caused an acquisition.",
      spendWindow:"Campaign spend is matched to the selected acquisition date window. This simplifying policy requires business-owner agreement.",
      contribution:"Monthly contribution is subscription revenue less configured variable costs, weighted by attribution.",
      retention:"Recorded retention uses active divided by active plus cancelled equivalents with matching-currency monthly records.",
      coverage:"Coverage is known matching-currency customer equivalents divided by all acquired customer equivalents. Missing and foreign-currency records are not silently counted as churn.",
      currency:"Only exact currency-code matches are included; no FX conversion is performed.",
      payback:"Payback is calculated only when monthly contribution per active customer is positive."
    },
    sourceLineage:{
      spendRecordIds:includedSpend.map(row=>row.id),
      excludedSpendRecordIds:excludedSpend.map(row=>row.id),
      acquisitionIds:input.acquisitionRows.map(row=>row.acquisition_id),
      matchingEconomicsRecordIds:observedRows.map(row=>row.economics_id),
      foreignCurrencyEconomicsRecordIds:foreignRows.map(row=>row.economics_id),
      missingEconomicsAcquisitionIds:missingRows.map(row=>row.acquisition_id)
    }
  };
}
