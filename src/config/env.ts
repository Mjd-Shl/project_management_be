import "dotenv/config";
import { z } from "zod";

const optionalString = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().min(1).optional()
);

const envSchema = z.object({
  NODE_ENV: z.enum([
    "development",
    "production",
    "test",
  ]).default("development"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  DATABASE_URL: z.url(),

  CORS_ORIGIN: z.string().min(1),

  JWT_SECRET: z.string().min(32),

  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).optional(),

  RESEND_API_KEY: optionalString,
  EMAIL_FROM: optionalString,

  SMTP_HOST: z.string().min(1).default("127.0.0.1"),

  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),

  FRONTEND_URL: z.url().optional(),

  S3_ENDPOINT: optionalString,
  S3_REGION: optionalString,
  S3_BUCKET: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,

  LOG_LEVEL: z.enum([
    "fatal",
    "error",
    "warn",
    "info",
    "debug",
    "trace",
    "silent",
  ]).default("info"),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error("Invalid environment variables:", result.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = result.data;