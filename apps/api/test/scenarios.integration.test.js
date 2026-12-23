import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("Scenario Lab saves reproducible simulations with tenant isolation and immutable lineage", {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== "true"
}, async t => {
  const { createApp } = await import("../src/app.js");
  const { pool, withTenant } = await import("../src/db/pool.js");
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  });

  async function call(path, { method = "GET", body, token } = {}) {
    const headers = new Headers();
    if (token) headers.set("Authorization", "Bearer " + token);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  }

  async function register(label) {
    const response = await call("/api/v1/auth/register", {
      method: "POST",
      body: {
        organisationName: "Scenario Lab " + label,
        email: "scenario-" + label + "-" + randomUUID() + "@example.test",
        password: "Test-password-2026-strong"
      }
    });
    assert.equal(response.status, 201, JSON.stringify(response.payload));
    return response.payload.data;
  }

  const owner = await register("owner");
  const token = owner.accessToken;
  const channel = await call("/api/v1/growth/channels", {
    method: "POST", token, body: { channelCode: "paid-search", name: "Paid Search" }
  });
  assert.equal(channel.status, 201, JSON.stringify(channel.payload));
  const campaign = await call("/api/v1/growth/campaigns", {
    method: "POST", token,
    body: { channelId: channel.payload.data.id, campaignCode: "december-cohort", name: "December Cohort" }
  });
  assert.equal(campaign.status, 201, JSON.stringify(campaign.payload));
  const campaignId = campaign.payload.data.id;

  const spend = await call("/api/v1/growth/spend", {
    method: "POST", token,
    body: {
      campaignId, sourceSystem: "scenario-test", sourceRecordId: "spend-" + randomUUID(),
      occurredOn: "2026-12-05", amount: "1000.00", currency: "INR", city: "Hyderabad"
    }
  });
  assert.equal(spend.status, 201, JSON.stringify(spend.payload));

  const acquisitionIds = [];
  for (let index = 0; index < 2; index++) {
    const acquisition = await call("/api/v1/growth/acquisitions", {
      method: "POST", token,
      body: {
        pseudonymousCustomerKey: "opaque-customer-key-" + randomUUID(),
        sourceSystem: "scenario-test",
        sourceRecordId: "acquisition-" + index + "-" + randomUUID(),
        acquiredAt: "2026-12-0" + (5 + index),
        city: "Hyderabad",
        attributionMethod: "last_touch",
        attributions: [{ campaignId, weight: "1.00000000" }]
      }
    });
    assert.equal(acquisition.status, 201, JSON.stringify(acquisition.payload));
    acquisitionIds.push(acquisition.payload.data.acquisition.id);
  }

  const economics = await call("/api/v1/growth/economics", {
    method: "POST", token,
    body: {
      acquisitionId: acquisitionIds[0], sourceSystem: "scenario-test",
      sourceRecordId: "economics-" + randomUUID(), monthStart: "2027-01-01",
      subscriptionRevenue: "1000.00", variableCosts: "400.00", currency: "INR", status: "active"
    }
  });
  assert.equal(economics.status, 201, JSON.stringify(economics.payload));

  const growthRun = await call("/api/v1/growth/metrics/calculate", {
    method: "POST", token,
    body: {
      campaignId, acquisitionPeriodStart: "2026-12-01", acquisitionPeriodEnd: "2026-12-31",
      contributionMonth: "2027-01-01", currency: "INR", city: "Hyderabad"
    }
  });
  assert.equal(growthRun.status, 201, JSON.stringify(growthRun.payload));
  assert.equal(growthRun.payload.data.customerAcquisitionCost, "500.0000");
  assert.equal(growthRun.payload.data.monthlyEconomicsCoverageRate, "50.0000");

  const activity = await call("/api/v1/costs/activities", {
    method: "POST", token,
    body: {
      sourceSystem: "scenario-test", sourceRecordId: "activity-" + randomUUID(),
      activityType: "delivery", status: "completed",
      activityTimestamp: "2026-12-05T09:00:00.000Z",
      completedAt: "2026-12-05T10:00:00.000Z", city: "Hyderabad"
    }
  });
  assert.equal(activity.status, 201, JSON.stringify(activity.payload));
  const costRecord = await call("/api/v1/costs/records", {
    method: "POST", token,
    body: {
      sourceSystem: "scenario-test", sourceRecordId: "shared-cost-" + randomUUID(),
      occurredOn: "2026-12-05", category: "delivery-fuel", amount: "200.00", currency: "INR",
      costScope: "shared", activityType: "delivery", allocationBasis: "completed_activities",
      city: "Hyderabad"
    }
  });
  assert.equal(costRecord.status, 201, JSON.stringify(costRecord.payload));
  const costRun = await call("/api/v1/costs/metrics/calculate", {
    method: "POST", token,
    body: {
      city: "Hyderabad", activityType: "delivery",
      periodStart: "2026-12-01", periodEnd: "2026-12-31", currency: "INR"
    }
  });
  assert.equal(costRun.status, 201, JSON.stringify(costRun.payload));
  assert.equal(costRun.payload.data.costPerCompletedActivity, "200.0000");

  const baselines = await call("/api/v1/scenarios/baselines?page=1&limit=100", { token });
  assert.equal(baselines.status, 200, JSON.stringify(baselines.payload));
  assert.equal(baselines.payload.data.growth.items.length, 1);
  assert.equal(baselines.payload.data.cost.items.length, 1);

  const created = await call("/api/v1/scenarios/runs", {
    method: "POST", token,
    body: {
      name: "Spend up, retention down",
      growthMetricRunId: growthRun.payload.data.id,
      costMetricRunId: costRun.payload.data.id,
      marketingSpendChangePct: 10,
      acquisitionVolumeChangePct: 0,
      contributionPerActiveChangePct: 10,
      retentionChangePp: -10,
      activityVolumeChangePct: 20,
      costPerActivityChangePct: -10
    }
  });
  assert.equal(created.status, 201, JSON.stringify(created.payload));
  assert.equal(created.payload.data.results.growth.projected.customerAcquisitionCost, "550.0000");
  assert.equal(created.payload.data.results.growth.projected.monthlyContribution, "594.00");
  assert.equal(created.payload.data.results.cost.projectedTotalAttributableCost, "216.00");
  assert.equal(created.payload.data.results.cost.totalAttributableCostDelta, "16.00");
  assert.equal(created.payload.data.sourceLineage.growthMetricRunId, growthRun.payload.data.id);
  assert.equal(created.payload.data.sourceLineage.costMetricRunId, costRun.payload.data.id);

  const list = await call("/api/v1/scenarios/runs?page=1&limit=50", { token });
  assert.equal(list.status, 200, JSON.stringify(list.payload));
  assert.equal(list.payload.data.items.length, 1);
  assert.equal(list.payload.data.items[0].id, created.payload.data.id);
  assert.equal(list.payload.data.items[0].projectedCac, "550.0000");

  const detail = await call("/api/v1/scenarios/runs/" + created.payload.data.id, { token });
  assert.equal(detail.status, 200, JSON.stringify(detail.payload));
  assert.equal(detail.payload.data.formulaVersion, "marginos-scenario-v1");
  assert.deepEqual(detail.payload.data.results, created.payload.data.results);

  const other = await register("other");
  const hidden = await call("/api/v1/scenarios/runs/" + created.payload.data.id, { token: other.accessToken });
  assert.equal(hidden.status, 404);

  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "UPDATE scenario_runs SET name=name WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id, created.payload.data.id]
  ), owner.user.id), /immutable snapshots/);
  await assert.rejects(withTenant(owner.tenant.id, client => client.query(
    "DELETE FROM scenario_runs WHERE tenant_id=$1 AND id=$2",
    [owner.tenant.id, created.payload.data.id]
  ), owner.user.id), /immutable snapshots/);
});
