import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const booleanFromString = (defaultValue = false) =>
  z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value === "") {
        return defaultValue;
      }

      return value === "true";
    });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  CORS_ORIGIN: z.string().default("*"),
  ADMIN_USERNAME: z.string().trim().optional(),
  ADMIN_PASSWORD: z.string().trim().optional(),
  ADMIN_TOKEN_SECRET: z.string().trim().optional(),
  ADMIN_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
  GEMINI_API_KEY: z.string().trim().optional(),
  WHATSAPP_NOTIFICATIONS_ENABLED: booleanFromString(false),
  WHATSAPP_PROVIDER: z.enum(["baileys", "meta"]).default("baileys"),
  WHATSAPP_BAILEYS_AUTH_DIR: z.string().default(".baileys_auth"),
  WHATSAPP_BAILEYS_GROUP_JID: z.string().optional(),
  WHATSAPP_BAILEYS_GROUP_SUBJECT: z.string().optional(),
  WHATSAPP_BAILEYS_USE_PAIRING_CODE: booleanFromString(false),
  WHATSAPP_BAILEYS_PAIRING_PHONE_NUMBER: z.string().optional(),
  WHATSAPP_MESSAGE_PREFIX: z.string().default("Novo lead de Discovery"),
  META_WEBHOOK_VERIFY_TOKEN: z.string().trim().optional(),
  META_APP_SECRET: z.string().trim().optional(),
  META_ACCESS_TOKEN: z.string().trim().optional(),
  META_PHONE_NUMBER_ID: z.string().trim().optional(),
  META_GRAPH_API_VERSION: z.string().trim().default("v27.0"),
  EMAIL_NOTIFICATIONS_ENABLED: booleanFromString(false),
  EMAIL_AUTO_REPLY_ENABLED: booleanFromString(false),
  EMAIL_PROVIDER: z.enum(["zoho-mail-api", "zoho-smtp"]).default("zoho-mail-api"),
  EMAIL_FROM_NAME: z.string().trim().optional(),
  EMAIL_FROM: z.string().trim().optional(),
  EMAIL_REPLY_TO: z.string().trim().optional(),
  EMAIL_INTERNAL_TO: z.string().trim().optional(),
  EMAIL_SUBJECT_PREFIX: z.string().default("Novo lead Discovery"),
  ZOHO_MAIL_API_BASE_URL: z.string().url().default("https://mail.zoho.com"),
  ZOHO_ACCOUNTS_BASE_URL: z.string().url().default("https://accounts.zoho.com"),
  ZOHO_MAIL_ACCOUNT_ID: z.string().trim().optional(),
  ZOHO_OAUTH_CLIENT_ID: z.string().trim().optional(),
  ZOHO_OAUTH_CLIENT_SECRET: z.string().trim().optional(),
  ZOHO_OAUTH_REFRESH_TOKEN: z.string().trim().optional(),
  // Legacy SMTP variables remain available to local-only outreach scripts.
  // The CRM API itself sends through Zoho Mail API over HTTPS.
  ZOHO_SMTP_HOST: z.string().default("smtp.zoho.com"),
  ZOHO_SMTP_PORT: z.coerce.number().int().positive().default(587),
  ZOHO_SMTP_SECURE: booleanFromString(false),
  ZOHO_SMTP_USER: z.string().trim().optional(),
  ZOHO_SMTP_PASS: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration", parsed.error.flatten().fieldErrors);
  throw new Error("Environment validation failed");
}

export const env = parsed.data;
