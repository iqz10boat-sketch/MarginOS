import {readFile,readdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {migrationPool} from "./db/pool.js";

const migrationsUrl=new URL("../../../database/migrations/",import.meta.url);
const names=(await readdir(fileURLToPath(migrationsUrl)))
  .filter(name=>/^\d+_[a-z0-9_]+\.sql$/i.test(name))
  .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
if(!names.length)throw new Error("No SQL migrations were found");

const client=await migrationPool.connect();
try{
  await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  for(const name of names){
    const version=name.replace(/\.sql$/i,"");
    const sql=await readFile(new URL(name,migrationsUrl),"utf8");
    await client.query("BEGIN");
    try{
      await client.query("SELECT pg_advisory_xact_lock(hashtext('marginos:migrations'))");
      const existing=await client.query("SELECT version FROM schema_migrations WHERE version=$1",[version]);
      if(existing.rowCount){await client.query("COMMIT");console.log("Already applied "+version);continue;}
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations(version) VALUES ($1)",[version]);
      await client.query("COMMIT");
      console.log("Applied "+version);
    }catch(error){
      await client.query("ROLLBACK").catch(()=>{});
      throw new Error("Migration "+version+" failed: "+error.message,{cause:error});
    }
  }
}catch(error){console.error("Migration failed",error.message);process.exitCode=1;}
finally{client.release();await migrationPool.end();}
