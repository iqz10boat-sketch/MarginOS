import test from "node:test";
import assert from "node:assert/strict";
import { getOverviewSectionsForRole } from "../src/services/overview-service.js";

test("Executive Overview advertises only domains readable by the current role", () => {
  assert.deepEqual(getOverviewSectionsForRole("operations_manager"), {
    spend: true,
    operations: true,
    cost: true,
    growth: false,
    scenarios: true,
    imports: ["ops_event","cost_activity","cost_record","spend_vendor","spend_purchase_order","spend_goods_receipt","spend_invoice"]
  });
  assert.deepEqual(getOverviewSectionsForRole("finance_admin"), {
    spend: true,
    operations: true,
    cost: true,
    growth: true,
    scenarios: true,
    imports: ["ops_event","cost_activity","cost_record","growth_spend","spend_vendor","spend_purchase_order","spend_goods_receipt","spend_invoice"]
  });
  const viewer = getOverviewSectionsForRole("viewer");
  assert.equal(viewer.spend, true);
  assert.equal(viewer.operations, true);
  assert.equal(viewer.growth, true);
  assert.equal(viewer.scenarios, true);
  assert.deepEqual(viewer.imports, ["ops_event","cost_activity","cost_record","growth_spend","spend_vendor","spend_purchase_order","spend_goods_receipt","spend_invoice"]);
});
