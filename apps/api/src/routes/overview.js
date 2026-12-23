import { Router } from "express";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { asyncRoute, ok } from "../lib/http.js";
import { getExecutiveOverview } from "../services/overview-service.js";

const router = Router();
router.use(authenticate);

router.get("/", asyncRoute(async (req, res) => {
  const result = await withTenant(req.auth.tenantId, client => getExecutiveOverview(client, {
    tenantId: req.auth.tenantId,
    role: req.auth.role
  }), req.auth.userId);
  ok(res, result);
}));

export default router;
