import Decimal from "decimal.js";
Decimal.set({ precision: 32, rounding: Decimal.ROUND_HALF_UP });

export function decimal(value, field = "amount") {
  if (typeof value !== "string" && typeof value !== "number") throw new TypeError(field + " must be a decimal string or number");
  const result = new Decimal(String(value));
  if (!result.isFinite()) throw new TypeError(field + " must be finite");
  return result;
}
export function money(value) { return decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2); }
export function quantity(value) { return decimal(value).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4); }
export function sumLineAmounts(lines) {
  return lines.reduce((total, line) => total.plus(decimal(line.quantity).times(decimal(line.unitPrice))), new Decimal(0));
}
export function calculateRateExposure(quantityValue, invoiceRate, agreedRate) {
  return decimal(quantityValue).times(decimal(invoiceRate).minus(decimal(agreedRate)).abs()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
