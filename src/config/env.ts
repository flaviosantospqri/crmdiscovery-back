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
  WHATSAPP_NOTIFICATIONS_ENABLED: booleanFromString(false),
  WHATSAPP_BAILEYS_AUTH_DIR: z.string().default(".baileys_auth"),
  WHATSAPP_BAILEYS_GROUP_JID: z.string().optional(),
  WHATSAPP_BAILEYS_GROUP_SUBJECT: z.string().optional(),
  WHATSAPP_BAILEYS_USE_PAIRING_CODE: booleanFromString(false),
  WHATSAPP_BAILEYS_PAIRING_PHONE_NUMBER: z.string().optional(),
  WHATSAPP_MESSAGE_PREFIX: z.string().default("Novo lead de Discovery"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration", parsed.error.flatten().fieldErrors);
  throw new Error("Environment validation failed");
}

export const env = parsed.data;
