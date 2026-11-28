import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { env } from "../../config/env.js";
import { getCrmUserByUsername } from "./users.service.js";

type AdminTokenPayload = {
  sub: string;
  exp: number;
};

const TOKEN_HEADER = {
  alg: "HS256",
  typ: "JWT",
};

function getTokenSecret() {
  if (!env.ADMIN_TOKEN_SECRET) {
    throw new Error("ADMIN_TOKEN_SECRET is not configured");
  }

  return env.ADMIN_TOKEN_SECRET;
}

function encodeBase64Url(value: string) {
  return Buffer.from(value).toString("base64url");
}

function decodeBase64Url<T>(value: string): T {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as T;
}

function createSignature(input: string) {
  return crypto.createHmac("sha256", getTokenSecret()).update(input).digest("base64url");
}

function compareSignatures(expected: string, actual: string) {
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);

  if (expectedBuffer.length !== actualBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, actualBuffer);
}

export function isAdminConfigured() {
  return Boolean(env.ADMIN_USERNAME && env.ADMIN_PASSWORD && env.ADMIN_TOKEN_SECRET);
}

export function validateAdminCredentials(username: string, password: string) {
  return (
    isAdminConfigured() &&
    username === env.ADMIN_USERNAME &&
    password === env.ADMIN_PASSWORD
  );
}

export function issueAdminToken(username: string) {
  const expiresAt = Date.now() + env.ADMIN_SESSION_TTL_HOURS * 60 * 60 * 1000;
  const encodedHeader = encodeBase64Url(JSON.stringify(TOKEN_HEADER));
  const encodedPayload = encodeBase64Url(
    JSON.stringify({
      sub: username,
      exp: expiresAt,
    } satisfies AdminTokenPayload),
  );
  const signature = createSignature(`${encodedHeader}.${encodedPayload}`);

  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

export function verifyAdminToken(token: string) {
  const [encodedHeader, encodedPayload, signature] = token.split(".");

  if (!encodedHeader || !encodedPayload || !signature) {
    return null;
  }

  const expectedSignature = createSignature(`${encodedHeader}.${encodedPayload}`);

  if (!compareSignatures(expectedSignature, signature)) {
    return null;
  }

  const payload = decodeBase64Url<AdminTokenPayload>(encodedPayload);

  if (payload.exp < Date.now()) {
    return null;
  }

  return payload;
}

export async function requireAdminAuth(request: Request, response: Response, next: NextFunction) {
  if (!isAdminConfigured()) {
    response.status(503).json({
      message: "Admin area is not configured",
    });
    return;
  }

  const authorizationHeader = request.headers.authorization;

  if (!authorizationHeader?.startsWith("Bearer ")) {
    response.status(401).json({
      message: "Missing admin authorization",
    });
    return;
  }

  const token = authorizationHeader.slice("Bearer ".length);
  const payload = verifyAdminToken(token);

  if (!payload) {
    response.status(401).json({
      message: "Invalid or expired admin session",
    });
    return;
  }

  try {
    const user = await getCrmUserByUsername(payload.sub);
    if (user && !user.isActive) {
      response.status(401).json({ message: "This CRM account is inactive" });
      return;
    }

    // Existing sessions for the environment bootstrap account remain valid during rollout.
    if (!user && payload.sub.toLowerCase() !== env.ADMIN_USERNAME?.toLowerCase()) {
      response.status(401).json({ message: "CRM account not found" });
      return;
    }

    request.adminUser = {
      id: user?.id,
      username: user?.username ?? payload.sub,
      role: user?.role ?? "admin",
    };
    next();
  } catch {
    response.status(503).json({ message: "Could not verify CRM account" });
  }
}

export function requireAdminRole(request: Request, response: Response, next: NextFunction) {
  if (request.adminUser?.role !== "admin") {
    response.status(403).json({ message: "Administrator access is required" });
    return;
  }
  next();
}
