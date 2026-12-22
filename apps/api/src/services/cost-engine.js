import Decimal from "decimal.js";

function sum(values) {
  return values.reduce((total,value)=>total.plus(value),new Decimal(0));
}
function fixed(value,places=2) {
  return new Decimal(value).toDecimalPlaces(places,Decimal.ROUND_HALF_UP).toFixed(places);
}

export function calculateCostMetrics({
  records,
  activities,
  budget = null,
  currency,
  periodStart,
  periodEnd,
  activityType,
  city = null
}) {
  const inCurrency = records.filter(record=>record.currency===currency);
  const excluded = records.filter(record=>record.currency!==currency);
  const direct = inCurrency.filter(record=>record.cost_scope==="direct");
  const shared = inCurrency.filter(record=>record.cost_scope==="shared");
  const directCost = sum(direct.map(record=>record.amount));
  const sharedCost = sum(shared.map(record=>record.amount));
  const totalCost = directCost.plus(sharedCost);
  const completed = activities.filter(activity=>activity.status==="completed"&&activity.completed_at);
  const completedCount = completed.length;
  const unitCost = completedCount>0 ? totalCost.div(completedCount) : null;
  const planned = budget&&budget.currency===currency ? new Decimal(budget.planned_amount) : null;
  const variance = planned ? totalCost.minus(planned) : null;

  const categories = new Map();
  for(const record of inCurrency) {
    categories.set(record.category,(categories.get(record.category)??new Decimal(0)).plus(record.amount));
  }
  const contributors = [...categories.entries()]
    .map(([category,amount])=>({category,amount:fixed(amount)}))
    .sort((a,b)=>new Decimal(b.amount).comparedTo(a.amount));

  return {
    status:completedCount>0?"calculated":"no_completed_activity_denominator",
    formulaVersion:"cost-per-completed-activity-v1",
    formula:"(direct attributable cost + shared cost allocated to the activity cohort) / completed activities",
    period:{start:periodStart,end:periodEnd},
    dimensions:{activityType,city,currency},
    directCost:fixed(directCost),
    sharedCost:fixed(sharedCost),
    totalAttributableCost:fixed(totalCost),
    completedActivityCount:completedCount,
    costPerCompletedActivity:unitCost===null?null:fixed(unitCost,4),
    plannedCost:planned===null?null:fixed(planned),
    costVariance:variance===null?null:fixed(variance),
    foreignCurrencyRecordCount:excluded.length,
    contributors,
    inclusionPolicy:{
      directCosts:"Direct costs must reference an activity of the selected type/city and fall within the selected cost date period.",
      sharedCosts:"Shared cost pools are included for the selected type/city and allocated by completed-activity count.",
      denominator:"Only activities with status=completed and a completion timestamp inside the selected period are counted.",
      currency:"Only exact currency-code matches are included; no foreign-exchange conversion is performed."
    },
    sourceLineage:{
      costRecordIds:inCurrency.map(record=>record.id),
      excludedCurrencyRecordIds:excluded.map(record=>record.id),
      activityIds:completed.map(activity=>activity.id),
      budgetId:planned===null?null:budget.id
    }
  };
}
