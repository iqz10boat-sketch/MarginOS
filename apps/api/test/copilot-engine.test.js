import test from "node:test";
import assert from "node:assert/strict";
import { classifyQuestion, COPILOT_TEMPLATES, getCopilotCapabilities } from "../src/services/copilot-engine.js";
import { hasPermission } from "../src/middleware/permissions.js";

test("Copilot maps supported language to fixed registered query IDs", () => {
  assert.equal(classifyQuestion("Give me an overview"), "overview");
  assert.equal(classifyQuestion("Show open invoice reconciliation exceptions"), "spend_exceptions");
  assert.equal(classifyQuestion("Which operational SLA delays are still open?"), "operations_exceptions");
  assert.equal(classifyQuestion("Show recent cost per completed activity"), "cost_metrics");
  assert.equal(classifyQuestion("Show campaign CAC and payback"), "growth_metrics");
  assert.equal(classifyQuestion("List recent saved what-if simulations"), "scenario_runs");
});

test("Copilot refuses ambiguous and unregistered questions instead of generating a query", () => {
  assert.equal(classifyQuestion("Show me everything"), null);
  assert.equal(classifyQuestion("SELECT * FROM users"), null);
  assert.equal(classifyQuestion("delete invoice rows"), null);
  assert.equal(classifyQuestion(""), null);
  assert.equal(classifyQuestion(null), null);
});

test("registered Copilot capabilities retain their source-module permission boundaries", () => {
  assert.equal(COPILOT_TEMPLATES.length, 5);
  for (const item of COPILOT_TEMPLATES) {
    assert.ok(item.permission.endsWith(".read"));
    assert.ok(item.href.startsWith("/"));
  }
  const viewer = getCopilotCapabilities("viewer", hasPermission);
  assert.equal(viewer.modelConnected, false);
  assert.ok(viewer.capabilities.some(item => item.id === "overview"));
  assert.ok(viewer.capabilities.some(item => item.id === "operations_exceptions"));
});
