import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { migrationPool } from "./db/pool.js";

const migrationUrl = new URL("../../../database/migrations/001_initial.sql", import.meta.url);
const migration = await readFile(fileURLToPath(migrationUrl), "utf8");
const client = await migrationPool.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtext('marginos:migrations'))");
  await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const existing = await client.query("SELECT version FROM schema_migrations WHERE version='001_initial'");
  if (!existing.rowCount) {
    await client.query(migration);
    await client.query("INSERT INTO schema_migrations(version) VALUES ('001_initial')");
  }
  await client.query("COMMIT");
  console.log(existing.rowCount ? "No pending migrations" : "Applied 001_initial");
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Migration failed", error.message);
  process.exitCode = 1;
} finally { client.release(); await migrationPool.end(); }
