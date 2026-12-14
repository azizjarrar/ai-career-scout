// Loads and validates environment variables from .env with Zod (never logs secrets).
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3100),
  DRY_RUN: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  TIMEZONE: z.string().default("Africa/Tunis"),

  AZURE_OPENAI_ENDPOINT: z.string().url(),
  AZURE_FOUNDRY_PROJECT_ENDPOINT: z.string().url().optional(),
  AZURE_OPENAI_API_KEY: z.string().min(10),
  AZURE_MODEL_FAST: z.string().min(1).default("gpt-6-luna"),
  AZURE_MODEL_STRONG: z.string().min(1).default("gpt-6.2-sol"),

  SERPER_API_KEY: z.string().min(10),
  HUNTER_API_KEY: z.string().optional(),

  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM_NAME: z.string().default("Aziz Jarrar"),

  ADMIN_PASSWORD_HASH: z.string().optional(),
  SESSION_SECRET: z.string().min(16).default("local-dev-change-before-deploy-0000"),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${missing}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}
