import { createApp, logger } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";

const app = createApp();
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, "MarginOS API listening"));

async function shutdown(signal) {
  logger.info({ signal }, "Shutting down MarginOS API");
  server.close(async () => { await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
