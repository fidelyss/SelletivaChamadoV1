import path from "node:path";
import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3333),
  APP_URL: z.string().url().default("http://localhost:5173"),
  API_URL: z.string().url().default("http://localhost:3333"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatório"),
  STORAGE_DIR: z.string().default("./storage"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET precisa de pelo menos 32 caracteres"),
  SESSION_TTL_HOURS: z.coerce.number().default(12),
  AUTH_DEV_LOGIN: bool,
  BOOTSTRAP_ADMIN_EMAILS: z.string().optional().default(""),

  ENTRA_TENANT_ID: z.string().optional().default(""),
  ENTRA_CLIENT_ID: z.string().optional().default(""),
  ENTRA_CLIENT_SECRET: z.string().optional().default(""),

  MAILBOX_ADDRESS: z.string().optional().default(""),
  MAILBOX_POLL_SECONDS: z.coerce.number().min(10).default(45),
  MAILBOX_PROCESSED_FOLDER: z.string().default("Processados"),
  ALLOWED_SENDER_DOMAINS: z.string().optional().default(""),

  ANTHROPIC_API_KEY: z.string().optional().default(""),
  AI_MODEL: z.string().default("claude-opus-5-5"),
  AI_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Configuração inválida:", z.prettifyError(parsed.error));
  process.exit(1);
}

const raw = parsed.data;

export const env = {
  ...raw,
  isProd: raw.NODE_ENV === "production",
  storageDir: path.resolve(raw.STORAGE_DIR),
  devLoginEnabled: raw.AUTH_DEV_LOGIN && raw.NODE_ENV !== "production",
  entraConfigured: Boolean(raw.ENTRA_TENANT_ID && raw.ENTRA_CLIENT_ID && raw.ENTRA_CLIENT_SECRET),
  mailboxConfigured: Boolean(
    raw.ENTRA_TENANT_ID && raw.ENTRA_CLIENT_ID && raw.ENTRA_CLIENT_SECRET && raw.MAILBOX_ADDRESS,
  ),
  aiConfigured: raw.AI_ENABLED && Boolean(raw.ANTHROPIC_API_KEY),
  bootstrapAdminEmails: raw.BOOTSTRAP_ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  allowedSenderDomains: raw.ALLOWED_SENDER_DOMAINS.split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean),
};
