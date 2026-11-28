import crypto from "node:crypto";
import { promisify } from "node:util";
import { pool } from "../../db/pool.js";
import { env } from "../../config/env.js";

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;
const USER_COLUMNS = `id, username, email, display_name, role, is_active, created_at, updated_at`;

export type CrmRole = "admin" | "commercial";
export type CrmUser = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: CrmRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

function mapUser(row: Record<string, unknown>): CrmUser {
  return {
    id: String(row.id),
    username: String(row.username),
    email: String(row.email),
    displayName: String(row.display_name),
    role: row.role as CrmRole,
    isActive: Boolean(row.is_active),
    createdAt: (row.created_at as Date).toISOString(),
    updatedAt: (row.updated_at as Date).toISOString(),
  };
}

async function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string) {
  const [algorithm, salt, hash] = stored.split("$");
  if (algorithm !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** Creates the initial administrator from the existing Render environment credentials once. */
export async function ensureBootstrapAdmin() {
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) return;
  const existing = await pool.query(`SELECT id FROM crm_users WHERE LOWER(username)=LOWER($1)`, [env.ADMIN_USERNAME]);
  const passwordHash = await hashPassword(env.ADMIN_PASSWORD);
  if (existing.rows[0]) {
    await pool.query(
      `UPDATE crm_users SET password_hash=$2, role='admin', updated_at=NOW() WHERE id=$1`,
      [existing.rows[0].id, passwordHash],
    );
    return;
  }

  await pool.query(
    `INSERT INTO crm_users(username,email,display_name,password_hash,role)
     VALUES($1,$2,$3,$4,'admin') ON CONFLICT DO NOTHING`,
    [env.ADMIN_USERNAME, env.ADMIN_USERNAME.includes("@") ? env.ADMIN_USERNAME : `${env.ADMIN_USERNAME}@local.fllatech`, env.ADMIN_USERNAME, passwordHash],
  );
}

export async function authenticateCrmUser(username: string, password: string) {
  const result = await pool.query(`SELECT ${USER_COLUMNS}, password_hash FROM crm_users WHERE LOWER(username)=LOWER($1)`, [username]);
  const row = result.rows[0];
  if (!row || !row.is_active || !(await verifyPassword(password, row.password_hash))) return null;
  return mapUser(row);
}

export async function getCrmUserByUsername(username: string) {
  const result = await pool.query(`SELECT ${USER_COLUMNS} FROM crm_users WHERE LOWER(username)=LOWER($1)`, [username]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function listCrmUsers() {
  const result = await pool.query(`SELECT ${USER_COLUMNS} FROM crm_users ORDER BY created_at ASC`);
  return result.rows.map(mapUser);
}

export async function createCrmUser(input: { username: string; email: string; displayName: string; password: string; role: CrmRole }) {
  const passwordHash = await hashPassword(input.password);
  const result = await pool.query(
    `INSERT INTO crm_users(username,email,display_name,password_hash,role)
     VALUES($1,$2,$3,$4,$5) RETURNING ${USER_COLUMNS}`,
    [input.username, input.email, input.displayName, passwordHash, input.role],
  );
  return mapUser(result.rows[0]);
}

export async function setCrmUserActive(userId: string, isActive: boolean) {
  const result = await pool.query(
    `UPDATE crm_users target SET is_active=$2, updated_at=NOW()
     WHERE id=$1 AND (
       target.role <> 'admin' OR $2 = TRUE OR
       (SELECT COUNT(*) FROM crm_users admins WHERE admins.role='admin' AND admins.is_active AND admins.id<>target.id) > 0
     ) RETURNING ${USER_COLUMNS}`,
    [userId, isActive],
  );
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function deleteCrmUser(userId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(73401922)");
    const target = await client.query(`SELECT role,is_active FROM crm_users WHERE id=$1 FOR UPDATE`, [userId]);
    if (!target.rows[0]) {
      await client.query("ROLLBACK");
      return "missing" as const;
    }
    if (target.rows[0].role === "admin" && target.rows[0].is_active) {
      const count = await client.query(`SELECT COUNT(*)::int AS total FROM crm_users WHERE role='admin' AND is_active`);
      if (count.rows[0].total <= 1) {
        await client.query("ROLLBACK");
        return "last_admin" as const;
      }
    }
    await client.query(`DELETE FROM crm_users WHERE id=$1`, [userId]);
    await client.query("COMMIT");
    return "deleted" as const;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
