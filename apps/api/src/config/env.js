import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  MIGRATION_DATABASE_URL: z.string().url().optional(),
  JWT_ACCESS_SECRET: z.string().min(32),
  CUSTOMER_KEY_HASH_SECRET: z.string().min(32).optional(),
  ACCESS_TOKEN_TTL: z.string().default("10m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  COOKIE_SECURE: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  ALLOW_SIGNUP: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  REDIS_URL: z.string().url().default("redis://localhost:6379")
});
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
  throw new Error("Invalid environment configuration: " + details);
}
if (parsed.data.NODE_ENV === "production" && !parsed.data.CUSTOMER_KEY_HASH_SECRET) {
  throw new Error("CUSTOMER_KEY_HASH_SECRET is required in production");
}
export const env = parsed.data;
