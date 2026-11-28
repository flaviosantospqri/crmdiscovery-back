import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "./pool.js";

export async function runMigrations() {
  const migrationsPath = path.resolve(process.cwd(), "migrations");
  const migrationFiles = (await readdir(migrationsPath))
    .filter((file) => /^\d+_.+\.sql$/.test(file))
    .sort();

  for (const migrationFile of migrationFiles) {
    const sql = await readFile(path.join(migrationsPath, migrationFile), "utf8");
    await pool.query(sql);
  }
}
