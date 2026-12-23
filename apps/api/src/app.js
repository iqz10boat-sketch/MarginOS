import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import pino from "pino";
import { env } from "./config/env.js";
import { requestContext } from "./lib/http.js";
import { notFoundHandler, errorHandler } from "./middleware/error-handler.js";
import authRoutes from "./routes/auth.js";
import spendGuardRoutes from "./routes/spendguard.js";
import creditNoteRoutes from "./routes/credit-notes.js";
import contractRoutes from "./routes/contracts.js";
import opsRadarRoutes from "./routes/opsradar.js";
import costRoutes from "./routes/costs.js";
import growthRoutes from "./routes/growth.js";
import scenarioRoutes from "./routes/scenarios.js";
import auditRoutes from "./routes/audit.js";
import importRoutes from "./routes/imports.js";
import reportRoutes from "./routes/reports.js";
import evidenceRoutes from "./routes/evidence.js";
import adminRoutes from "./routes/admin.js";
import { pool } from "./db/pool.js";

export const logger = pino({
  level: env.NODE_ENV === "production" ? "info" : "debug",
  redact: ["req.headers.authorization", "req.headers.cookie", "res.headers.set-cookie"]
});

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({
    origin(origin, callback) {
      if (!origin || origin === env.WEB_ORIGIN) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "X-CSRF-Token", "X-Request-ID"]
  }));
  app.use(express.json({ limit: "1mb", strict: true }));
  app.use(cookieParser());
  app.use(requestContext);
  app.use(pinoHttp({ logger, genReqId: (req) => req.requestId, customProps: (req) => ({ requestId: req.requestId }) }));

  app.get("/health/live", (_req, res) => res.json({ status: "ok" }));
  app.get("/health/ready", async (_req, res, next) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ready", dependencies: { postgres: "ok" } });
    } catch (error) { next(error); }
  });
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1", spendGuardRoutes);
  app.use("/api/v1/credit-notes", creditNoteRoutes);
  app.use("/api/v1/contracts", contractRoutes);
  app.use("/api/v1/operations", opsRadarRoutes);
  app.use("/api/v1/costs", costRoutes);
  app.use("/api/v1/growth", growthRoutes);
  app.use("/api/v1/scenarios", scenarioRoutes);
  app.use("/api/v1/audit", auditRoutes);
  app.use("/api/v1/imports", importRoutes);
  app.use("/api/v1/reports", reportRoutes);
  app.use("/api/v1/copilot", evidenceRoutes);
  app.use("/api/v1/admin", adminRoutes);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
