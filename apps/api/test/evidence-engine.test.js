import test from "node:test";
import assert from "node:assert/strict";
import { classifyEvidenceQuestion } from "../src/services/evidence-service.js";
import { hasPermission } from "../src/middleware/permissions.js";

test("Evidence Copilot routes supported questions to fixed query tools",()=>{
  assert.equal(classifyEvidenceQuestion("Show open operational exceptions"),"open_operations_exceptions");
  assert.equal(classifyEvidenceQuestion("What is the latest CAC and payback?"),"growth_metrics");
  assert.equal(classifyEvidenceQuestion("Find cost per completed activity"),"cost_metrics");
  assert.equal(classifyEvidenceQuestion("Compare saved what if scenarios"),"saved_scenarios");
  assert.equal(classifyEvidenceQuestion("Show recent reports"),"saved_reports");
  assert.throws(()=>classifyEvidenceQuestion("Run arbitrary SQL against invoices"),/outside the supported evidence registry/);
});

test("Evidence Copilot access is separate from domain query permissions",()=>{
  assert.equal(hasPermission("analyst","copilot.read"),true);
  assert.equal(hasPermission("finance_reviewer","copilot.read"),true);
  assert.equal(hasPermission("analyst","reports.read"),true);
  assert.equal(hasPermission("viewer","copilot.read"),true);
  assert.equal(hasPermission("unknown_role","copilot.read"),false);
});
