import "dotenv/config";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import pino from "pino";

const logger = pino({ level: process.env.NODE_ENV === "production" ? "info" : "debug" });
const connection = new IORedis(process.env.REDIS_URL || "redis://localhost:6379", { maxRetriesPerRequest: null, enableReadyCheck: true });
connection.on("error", (error) => logger.error({ err: error }, "Redis connection error"));

const worker = new Worker("marginos-background", async (job) => {
  if (job.name === "system:ping") return { processedAt: new Date().toISOString() };
  throw new Error("Unsupported background job: " + job.name);
}, { connection, concurrency: 5, limiter: { max: 50, duration: 1000 } });

worker.on("completed", (job) => logger.info({ jobId: job.id, name: job.name }, "Background job completed"));
worker.on("failed", (job, error) => logger.error({ jobId: job?.id, name: job?.name, err: error }, "Background job failed"));
worker.on("error", (error) => logger.error({ err: error }, "Worker error"));
logger.info("MarginOS background worker started");

async function shutdown() {
  await worker.close();
  await connection.quit();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
