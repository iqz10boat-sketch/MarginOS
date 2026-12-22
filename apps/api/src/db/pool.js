import pg from "pg";
import { env } from "../config/env.js";

const { Pool } = pg;
const common = { max: 12, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000, statement_timeout: 15_000 };
export const pool = new Pool({ ...common, connectionString: env.DATABASE_URL, application_name: "marginos-api" });
export const migrationPool = new Pool({ ...common, connectionString: env.MIGRATION_DATABASE_URL || env.DATABASE_URL, max: 2, application_name: "marginos-migrator" });

pool.on("error", (error) => console.error("Unexpected idle PostgreSQL client error", error));

export async function withTenant(tenantId, callback, userId = null) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.user_id',$2,true)", [tenantId, userId ?? ""]);
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

export async function withSystemTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}
