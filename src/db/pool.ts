import { Pool } from "pg";
import { env } from "../config/env.js";

function resolveSslConfig() {
  const databaseUrl = env.DATABASE_URL.toLowerCase();
  const requiresSsl = databaseUrl.includes("sslmode=require") || databaseUrl.includes("neon.tech");

  if (!requiresSsl) {
    return false;
  }

  return {
    rejectUnauthorized: false,
  };
}

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: resolveSslConfig(),
});
