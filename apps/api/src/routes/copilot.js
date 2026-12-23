import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { withTenant } from "../db/pool.js";
import { authenticate } from "../middleware/auth.js";
import { asyncRoute, ok } from "../lib/http.js";
import { badRequest } from "../lib/errors.js";
import { getCapabilities, runCopilotQuestion } from "../services/copilot-service.js";

const router = Router();
router.use(authenticate);

const askLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many Copilot queries. Try again shortly." } }
});

const askSchema = z.object({
  question: z.string().trim().min(4).max(500)
}).strict();

router.get("/capabilities", asyncRoute(async (req, res) => {
  ok(res, getCapabilities(req.auth.role));
}));

router.post("/ask", askLimiter, asyncRoute(async (req, res) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    throw badRequest("Question validation failed", parsed.error.flatten());
  }
  const result = await withTenant(req.auth.tenantId, client => runCopilotQuestion(client, {
    tenantId: req.auth.tenantId,
    actorId: req.auth.userId,
    requestId: req.requestId,
    role: req.auth.role,
    question: parsed.data.question
  }), req.auth.userId);
  ok(res, result);
}));

export default router;
