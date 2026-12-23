import test from "node:test";
import assert from "node:assert/strict";
import { hasPermission } from "../src/middleware/permissions.js";

test("Report read/write permissions are separated by role",()=>{
  assert.equal(hasPermission("analyst","reports.read"),true);
  assert.equal(hasPermission("auditor","reports.read"),true);
  assert.equal(hasPermission("analyst","reports.write"),false);
  assert.equal(hasPermission("finance_admin","reports.write"),true);
  assert.equal(hasPermission("operations_manager","reports.write"),true);
});
