import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute, ok, pagination } from "../lib/http.js";
import { badRequest } from "../lib/errors.js";

const router = Router();
router.use(authenticate);
const filtersSchema = z.object({
  action: z.string().trim().min(1).max(120).optional(),
  resourceType: z.string().trim().min(1).max(80).optional(),
  outcome: z.enum(["success", "failure"]).optional(),
  actorId: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional()
});

router.get("/events", requirePermission("audit.read"), asyncRoute(async (req, res) => {
  const parsed = filtersSchema.safeParse(req.query);
  if (!parsed.success) throw badRequest("Audit filters are invalid", parsed.error.flatten());
  const filters = parsed.data;
  if (filters.from && filters.to && Date.parse(filters.from) > Date.parse(filters.to)) {
    throw badRequest("Audit time range start must be before its end");
  }
  const { limit, offset, page } = pagination(req.query);
  const result = await withTenant(req.auth.tenantId, async client => {
    const values = [req.auth.tenantId];
    const clauses = ["a.tenant_id=$1"];
    const add = (column, value) => {
      if (value === undefined) return;
      values.push(value);
      clauses.push(column + "=$" + values.length);
    };
    add("a.action", filters.action);
    add("a.resource_type", filters.resourceType);
    add("a.outcome", filters.outcome);
    add("a.actor_id", filters.actorId);
    if (filters.from) {
      values.push(filters.from);
      clauses.push("a.created_at >= $" + values.length);
    }
    if (filters.to) {
      values.push(filters.to);
      clauses.push("a.created_at <= $" + values.length);
    }
    const where = clauses.join(" AND ");
    const count = await client.query("SELECT count(*)::int AS total FROM audit_events a WHERE " + where, values);
    const pageValues = [...values, limit, offset];
    const rows = await client.query(
      `SELECT a.id,a.actor_id,u.email AS actor_email,a.action,a.resource_type,a.resource_id,
              a.request_id,a.outcome,a.metadata,a.created_at
       FROM audit_events a LEFT JOIN users u ON u.id=a.actor_id
       WHERE ${where}
       ORDER BY a.created_at DESC,a.id DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      pageValues
    );
    return { items: rows.rows, total: count.rows[0].total };
  }, req.auth.userId);
  ok(res, { ...result, page, limit, pages: Math.ceil(result.total / limit) });
}));
export default router;
