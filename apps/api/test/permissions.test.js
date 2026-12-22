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
