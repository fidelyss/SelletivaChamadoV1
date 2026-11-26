// Sobe um PostgreSQL real (binários embutidos via npm) para desenvolvimento local,
// sem precisar instalar Postgres nem Docker na máquina do desenvolvedor.
//   npm run db:start   -> postgresql://postgres:postgres@localhost:5433/selletiva_chamados
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const port = Number(process.env.DEV_DB_PORT ?? 5433);
const databaseDir = path.resolve(".data/pg");
const dbName = "selletiva_chamados";

const pg = new EmbeddedPostgres({
  databaseDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  // No Windows o initdb usaria WIN1252; forçamos UTF-8 (igual à produção) para aceitar qualquer caractere
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});

if (!existsSync(path.join(databaseDir, "PG_VERSION"))) {
  console.log("Inicializando cluster Postgres em", databaseDir);
  await pg.initialise();
}

await pg.start();
try {
  await pg.createDatabase(dbName);
  console.log(`Banco "${dbName}" criado.`);
} catch {
  // já existe
}

console.log(`\nPostgres rodando: postgresql://postgres:postgres@localhost:${port}/${dbName}`);
console.log("Ctrl+C para parar.\n");

const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
setInterval(() => {}, 1 << 30);
