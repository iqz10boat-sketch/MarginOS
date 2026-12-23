import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { requirePermission } from "../middleware/permissions.js";
import { asyncRoute, ok } from "../lib/http.js";
import { badRequest } from "../lib/errors.js";
import { answerEvidenceQuestion } from "../services/evidence-service.js";

const router = Router();
router.use(authenticate);
const querySchema = z.object({
  question: z.string().trim().min(3).max(500),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  severity: z.enum(["low","medium","high","critical"]).optional()
}).strict();

router.post("/query", requirePermission("copilot.read"), asyncRoute(async (req, res) => {
  const parsed = querySchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Evidence query validation failed", parsed.error.flatten());
  const result = await withTenant(req.auth.tenantId, client => answerEvidenceQuestion(client, {
    tenantId: req.auth.tenantId, actorId: req.auth.userId, requestId: req.requestId,
    question: parsed.data.question, filters: parsed.data, role: req.auth.role
  }), req.auth.userId);
  ok(res, result);
}));
export default router;
