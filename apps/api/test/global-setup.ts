import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const TEST_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5433/selletiva_chamados_test";

export default async function setup() {
  const url = new URL(TEST_URL);
  const dbName = url.pathname.slice(1);
  const adminUrl = new URL(TEST_URL);
  adminUrl.pathname = "/postgres";

  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
  } catch (err) {
    throw new Error(
      `Não consegui conectar no Postgres de teste (${adminUrl.host}). Rode "npm run db:start" na raiz.\n${String(err)}`,
    );
  }
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
  if (!exists.rowCount) await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  execSync("npx prisma migrate deploy", {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: TEST_URL },
    stdio: "pipe",
  });
}
