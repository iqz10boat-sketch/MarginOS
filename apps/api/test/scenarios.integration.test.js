import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Scenario Lab combines tenant-owned growth and cost snapshots into immutable scenarios", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async (t) => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await pool.end(); });

  async function call(path, { method = "GET", body, token } = {}) {
    const headers = new Headers();
    if (token) headers.set("Authorization", "Bearer " + token);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  const registration = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Scenario Lab Test", email: "scenario-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(registration.status, 201, JSON.stringify(registration.payload));
  const owner = registration.payload.data;
  const token = owner.accessToken;

  const channel = await call("/api/v1/growth/channels", { method: "POST", token, body: {
    channelCode: "paid-search", name: "Paid Search"
  }});
  assert.equal(channel.status, 201);
  const campaign = await call("/api/v1/growth/campaigns", { method: "POST", token, body: {
    channelId: channel.payload.data.id, campaignCode: "scenario-test", name: "Scenario Test Campaign"
  }});
  assert.equal(campaign.status, 201);
  const campaignId = campaign.payload.data.id;

  const spend = await call("/api/v1/growth/spend", { method: "POST", token, body: {
    campaignId, sourceSystem: "scenario-test", sourceRecordId: "spend-" + randomUUID(),
    occurredOn: "2026-12-05", amount: "1000.00", currency: "INR", city: "Hyderabad"
  }});
  assert.equal(spend.status, 201);
  const acquisition = await call("/api/v1/growth/acquisitions", { method: "POST", token, body: {
    pseudonymousCustomerKey: "scenario-customer-" + randomUUID(), sourceSystem: "scenario-test",
    sourceRecordId: "acq-" + randomUUID(), acquiredAt: "2026-12-06", city: "Hyderabad",
    attributionMethod: "last_touch", attributions: [{ campaignId, weight: "1.00000000" }]
  }});
  assert.equal(acquisition.status, 201);
  const economics = await call("/api/v1/growth/economics", { method: "POST", token, body: {
    acquisitionId: acquisition.payload.data.acquisition.id, sourceSystem: "scenario-test",
    sourceRecordId: "econ-" + randomUUID(), monthStart: "2027-01-01",
    subscriptionRevenue: "2000.00", variableCosts: "1000.00", currency: "INR", status: "active"
  }});
  assert.equal(economics.status, 201);
  const growthMetric = await call("/api/v1/growth/metrics/calculate", { method: "POST", token, body: {
    campaignId, acquisitionPeriodStart: "2026-12-01", acquisitionPeriodEnd: "2026-12-31",
    contributionMonth: "2027-01-01", currency: "INR", city: "Hyderabad"
  }});
  assert.equal(growthMetric.status, 201, JSON.stringify(growthMetric.payload));

  const activity = await call("/api/v1/costs/activities", { method: "POST", token, body: {
    sourceSystem: "scenario-test", sourceRecordId: "activity-" + randomUUID(),
    activityType: "delivery", status: "completed",
    activityTimestamp: "2026-12-05T09:00:00.000Z", completedAt: "2026-12-05T10:00:00.000Z",
    city: "Hyderabad", warehouse: "HYD-01"
  }});
  assert.equal(activity.status, 201, JSON.stringify(activity.payload));
  const costRecord = await call("/api/v1/costs/records", { method: "POST", token, body: {
    sourceSystem: "scenario-test", sourceRecordId: "cost-" + randomUUID(), occurredOn: "2026-12-05",
    category: "delivery_partner", description: "Scenario baseline cost", amount: "500.00",
    currency: "INR", costScope: "direct", activityType: "delivery", activityId: activity.payload.data.activity.id
  }});
  assert.equal(costRecord.status, 201, JSON.stringify(costRecord.payload));
  const costMetric = await call("/api/v1/costs/metrics/calculate", { method: "POST", token, body: {
    city: "Hyderabad", activityType: "delivery", periodStart: "2026-12-01",
    periodEnd: "2026-12-31", currency: "INR"
  }});
  assert.equal(costMetric.status, 201, JSON.stringify(costMetric.payload));

  const scenario = await call("/api/v1/scenarios/runs", { method: "POST", token, body: {
    name: "Spend up, conversion improves",
    growthMetricRunId: growthMetric.payload.data.id,
    costMetricRunId: costMetric.payload.data.id,
    marketingSpendChangePct: 20,
    acquisitionVolumeChangePct: 50,
    contributionPerActiveChangePct: 10,
    retentionChangePp: 0,
    activityVolumeChangePct: 100,
    costPerActivityChangePct: -10
  }});
  assert.equal(scenario.status, 201, JSON.stringify(scenario.payload));
  assert.equal(scenario.payload.data.growth.projected.customerAcquisitionCost, "800.0000");
  assert.equal(scenario.payload.data.growth.projected.monthlyContribution, "1650.00");
  assert.equal(scenario.payload.data.cost.projectedTotalAttributableCost, "900.00");

  const history = await call("/api/v1/scenarios/runs", { token });
  assert.equal(history.status, 200); assert.equal(history.payload.data.total, 1);
  const detail = await call("/api/v1/scenarios/runs/" + scenario.payload.data.id, { token });
  assert.equal(detail.status, 200);
  const other = await call("/api/v1/auth/register", { method: "POST", body: {
    organisationName: "Scenario Other", email: "scenario-other-" + randomUUID() + "@example.test",
    password: "Test-password-2026-strong"
  }});
  assert.equal(other.status, 201);
  const hidden = await call("/api/v1/scenarios/runs/" + scenario.payload.data.id, { token: other.payload.data.accessToken });
  assert.equal(hidden.status, 404);
  const foreignBaseline = await call("/api/v1/scenarios/runs", { method: "POST", token: other.payload.data.accessToken, body: {
    name: "Foreign baseline attempt", growthMetricRunId: growthMetric.payload.data.id
  }});
  assert.equal(foreignBaseline.status, 404);
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "UPDATE scenario_runs SET name='mutated' WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id, scenario.payload.data.id]
  ), owner.user.id), /scenario runs are immutable snapshots/);
});
