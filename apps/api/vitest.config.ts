import { defineConfig } from "vitest/config";

// Banco de teste separado, no mesmo Postgres de desenvolvimento (npm run db:start na raiz)
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5433/selletiva_chamados_test";

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    env: {
      NODE_ENV: "test",
      DATABASE_URL: TEST_DATABASE_URL,
      SESSION_SECRET: "segredo-de-teste-com-mais-de-32-caracteres-ok",
      AUTH_DEV_LOGIN: "true",
      STORAGE_DIR: "../../.data/test-storage",
      APP_URL: "http://localhost:5173",
      MAILBOX_ADDRESS: "chamados.ti@selletiva.local",
      AI_ENABLED: "false",
      ANTHROPIC_API_KEY: "",
      ENTRA_TENANT_ID: "",
      ENTRA_CLIENT_ID: "",
      ENTRA_CLIENT_SECRET: "",
    },
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
