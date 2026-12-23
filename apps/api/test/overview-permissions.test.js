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
    imports: ["ops_event","cost_activity","cost_record"]
  });
  assert.deepEqual(getOverviewSectionsForRole("finance_admin"), {
    spend: true,
    operations: true,
    cost: true,
    growth: true,
    scenarios: true,
    imports: ["ops_event","cost_activity","cost_record","growth_spend"]
  });
  const viewer = getOverviewSectionsForRole("viewer");
  assert.equal(viewer.spend, true);
  assert.equal(viewer.operations, true);
  assert.equal(viewer.growth, true);
  assert.equal(viewer.scenarios, true);
  assert.deepEqual(viewer.imports, ["ops_event","cost_activity","cost_record","growth_spend"]);
});
