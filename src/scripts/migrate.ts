import { runMigrations } from "../db/migrate.js";
import { pool } from "../db/pool.js";

async function main() {
  await runMigrations();
  console.log("Migrations completed");
  await pool.end();
}

main().catch(async (error) => {
  console.error("Migration failed", error);
  await pool.end();
  process.exit(1);
});
