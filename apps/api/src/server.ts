import { buildApp } from "./app";
import { prisma } from "./db";
import { env } from "./env";
import { startRealtimeListener } from "./lib/realtime";

const app = await buildApp();
const stopRealtime = await startRealtimeListener(app.log);

await app.listen({ host: "0.0.0.0", port: env.PORT });
app.log.info(
  {
    microsoftLogin: env.entraConfigured,
    mailbox: env.mailboxConfigured ? env.MAILBOX_ADDRESS : "não configurada (modo simulado)",
    ai: env.aiConfigured ? env.AI_MODEL : "desligada (heurística local)",
    devLogin: env.devLoginEnabled,
  },
  "Selletiva Chamados API no ar",
);

const shutdown = async (signal: string) => {
  app.log.info(`Recebido ${signal}, encerrando…`);
  await app.close();
  await stopRealtime();
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
