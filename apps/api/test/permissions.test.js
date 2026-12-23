import test from "node:test";
import assert from "node:assert/strict";
import { hasPermission } from "../src/middleware/permissions.js";

test("tenant owner has all permissions", () => {
  assert.equal(hasPermission("tenant_owner", "spend.write"), true);
  assert.equal(hasPermission("tenant_owner", "users.manage"), true);
});

test("finance reviewer can review spend but cannot write vendor master data", () => {
  assert.equal(hasPermission("finance_reviewer", "spend.review"), true);
  assert.equal(hasPermission("finance_reviewer", "spend.write"), false);
});

test("viewer has read-only permissions", () => {
  assert.equal(hasPermission("viewer", "spend.read"), true);
  assert.equal(hasPermission("viewer", "spend.review"), false);
});

test("cost write permission is limited to finance admins, operations managers and owners",()=>{
  assert.equal(hasPermission("finance_admin","cost.write"),true);
  assert.equal(hasPermission("operations_manager","cost.write"),true);
  assert.equal(hasPermission("finance_reviewer","cost.write"),false);
  assert.equal(hasPermission("analyst","cost.write"),false);
});

test("scenario permissions give write roles the ability to inspect their own runs", () => {
  assert.equal(hasPermission("finance_admin", "scenario.read"), true);
  assert.equal(hasPermission("finance_admin", "scenario.write"), true);
  assert.equal(hasPermission("operations_manager", "scenario.read"), true);
  assert.equal(hasPermission("operations_manager", "scenario.write"), true);
  assert.equal(hasPermission("finance_reviewer", "scenario.read"), true);
  assert.equal(hasPermission("finance_reviewer", "scenario.write"), false);
  assert.equal(hasPermission("viewer", "scenario.read"), true);
  assert.equal(hasPermission("viewer", "scenario.write"), false);
});
