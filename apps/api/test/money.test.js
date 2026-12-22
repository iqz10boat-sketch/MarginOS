import test from "node:test";
import assert from "node:assert/strict";
import { calculateRateExposure, money, sumLineAmounts } from "../src/lib/money.js";

test("money rounds using decimal half-up semantics", () => {
  assert.equal(money("1.005"), "1.01");
  assert.equal(money("10.994"), "10.99");
});

test("line totals avoid binary floating-point drift", () => {
  const total = sumLineAmounts([{ quantity: "0.1", unitPrice: "0.1" }, { quantity: "0.2", unitPrice: "0.2" }]);
  assert.equal(money(total.toString()), "0.05");
});

test("rate exposure is quantity multiplied by absolute rate difference", () => {
  assert.equal(calculateRateExposure("3.5", "108.25", "100.00").toFixed(2), "28.88");
});
