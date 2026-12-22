export async function writeAudit(client, {
  tenantId, actorId = null, action, resourceType, resourceId = null,
  requestId = null, outcome = "success", metadata = {}
}) {
  await client.query(
    `INSERT INTO audit_events
      (tenant_id, actor_id, action, resource_type, resource_id, request_id, outcome, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [tenantId, actorId, action, resourceType, resourceId, requestId, outcome, JSON.stringify(metadata)]
  );
}
