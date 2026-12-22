import test from "node:test";
import assert from "node:assert/strict";
import { decimal } from "../src/lib/money.js";

test("decimal rejects NaN and infinity", () => {
  assert.throws(() => decimal("NaN"));
  assert.throws(() => decimal("Infinity"));
});

test("decimal keeps large values exact", () => {
  assert.equal(decimal("9999999999999999.99").plus("0.01").toFixed(2), "10000000000000000.00");
});
