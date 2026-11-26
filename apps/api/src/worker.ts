/**
 * Worker de segundo plano (processo separado da API):
 *  - lê a caixa de chamados (Graph) e transforma e-mails em chamados/comentários;
 *  - envia a caixa de saída de notificações;
 *  - manutenção: fecha chamados resolvidos há X dias, limpa anexos órfãos e sessões expiradas.
 * Um advisory lock do Postgres garante um único worker ativo, mesmo com réplicas.
 */
import pino from "pino";
import pg from "pg";
import { prisma } from "./db";
import { env } from "./env";
import { publish } from "./lib/realtime";
import { removeFile } from "./lib/storage";
import {
  listInboxMessages,
  lookupDirectoryUser,
  moveToProcessed,
  replyToMessage,
  sendMail,
  toInboundEmail,
} from "./modules/email/graph";
import { processInboundEmail } from "./modules/email/inbound";

const log = pino({ level: env.isProd ? "info" : "debug", name: "worker" });
const LOCK_ID = 7_410_2026;
const AUTO_CLOSE_DAYS = 5;
const MAX_SEND_ATTEMPTS = 5;

const failures = new Map<string, number>();

async function pollMailbox() {
  if (!env.mailboxConfigured) return;
  const messages = await listInboxMessages(20);
  for (const m of messages) {
    try {
      const mail = await toInboundEmail(m);
      const result = await processInboundEmail(mail, { lookupDirectoryUser });
      await moveToProcessed(m.id);
      failures.delete(m.id);
      log.info({ subject: mail.subject, from: mail.fromEmail, ...result }, "E-mail processado");
    } catch (err) {
      const count = (failures.get(m.id) ?? 0) + 1;
      failures.set(m.id, count);
      log.error({ err, messageId: m.id, subject: m.subject, attempt: count }, "Falha ao processar e-mail");
      if (count >= 5) {
        // mensagem "venenosa": tira da caixa de entrada para não travar a fila; fica registrada no log
        await moveToProcessed(m.id).catch(() => {});
        failures.delete(m.id);
      }
    }
  }
}

async function sendOutbox() {
  const retryBefore = new Date(Date.now() - 2 * 60_000);
  const pending = await prisma.emailMessage.findMany({
    where: {
      direction: "OUTBOUND",
      attempts: { lt: MAX_SEND_ATTEMPTS },
      OR: [{ status: "PENDING" }, { status: "FAILED", processedAt: { lt: retryBefore } }],
    },
    orderBy: { createdAt: "asc" },
    take: 20,
  });

  for (const msg of pending) {
    if (!env.mailboxConfigured) {
      await prisma.emailMessage.update({
        where: { id: msg.id },
        data: { status: "SIMULATED", processedAt: new Date() },
      });
      log.debug({ to: msg.toEmails, subject: msg.subject }, "E-mail simulado (caixa não configurada)");
      continue;
    }
    try {
      if (msg.replyToGraphId) {
        try {
          await replyToMessage(msg.replyToGraphId, msg.toEmails, msg.subject, msg.bodyHtml ?? "");
        } catch (err) {
          // mensagem original pode ter sido apagada: envia como e-mail novo
          log.warn({ err }, "Falha ao responder no fio; enviando e-mail novo");
          await sendMail(msg.toEmails, msg.subject, msg.bodyHtml ?? "");
        }
      } else {
        await sendMail(msg.toEmails, msg.subject, msg.bodyHtml ?? "");
      }
      await prisma.emailMessage.update({
        where: { id: msg.id },
        data: { status: "SENT", processedAt: new Date(), attempts: { increment: 1 }, error: null },
      });
    } catch (err) {
      await prisma.emailMessage.update({
        where: { id: msg.id },
        data: {
          status: "FAILED",
          processedAt: new Date(),
          attempts: { increment: 1 },
          error: String((err as Error).message).slice(0, 1000),
        },
      });
      log.error({ err, id: msg.id }, "Falha ao enviar e-mail");
    }
  }
}

async function maintenance() {
  const now = new Date();

  // 1) Fecha chamados resolvidos há mais de N dias sem retorno do usuário
  const toClose = await prisma.ticket.findMany({
    where: { status: "RESOLVED", resolvedAt: { lt: new Date(now.getTime() - AUTO_CLOSE_DAYS * 86400_000) } },
    select: { id: true, number: true, queueId: true, requesterId: true },
  });
  for (const t of toClose) {
    await prisma.$transaction([
      prisma.ticket.update({ where: { id: t.id }, data: { status: "CLOSED", closedAt: now } }),
      prisma.ticketEvent.create({
        data: { ticketId: t.id, type: "STATUS_CHANGED", fromValue: "RESOLVED", toValue: "CLOSED" },
      }),
    ]);
    await publish({ type: "ticket.updated", ticketId: t.id, number: t.number, queueId: t.queueId, requesterId: t.requesterId });
  }
  if (toClose.length) log.info({ count: toClose.length }, "Chamados fechados automaticamente");

  // 2) Anexos enviados mas nunca vinculados a um chamado (upload abandonado)
  const orphans = await prisma.attachment.findMany({
    where: { ticketId: null, createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) } },
    select: { id: true, storageKey: true },
    take: 500,
  });
  for (const o of orphans) {
    await removeFile(o.storageKey).catch(() => {});
    await prisma.attachment.delete({ where: { id: o.id } }).catch(() => {});
  }

  // 3) Sessões expiradas
  await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
}

function every(name: string, ms: number, fn: () => Promise<void>) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await fn();
    } catch (err) {
      log.error({ err }, `Erro na tarefa ${name}`);
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(() => void tick(), ms);
}

async function main() {
  const lockClient = new pg.Client({ connectionString: env.DATABASE_URL });
  await lockClient.connect();
  for (;;) {
    const { rows } = await lockClient.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1) AS ok", [LOCK_ID]);
    if (rows[0]?.ok) break;
    log.info("Outro worker está ativo; aguardando 30s");
    await new Promise((r) => setTimeout(r, 30_000));
  }

  log.info(
    {
      mailbox: env.mailboxConfigured ? env.MAILBOX_ADDRESS : "não configurada — e-mails de saída ficam SIMULATED",
      pollSeconds: env.MAILBOX_POLL_SECONDS,
    },
    "Worker iniciado",
  );

  const timers = [
    every("caixa de entrada", env.MAILBOX_POLL_SECONDS * 1000, pollMailbox),
    every("caixa de saída", 10_000, sendOutbox),
    every("manutenção", 60 * 60_000, maintenance),
  ];

  const shutdown = async () => {
    timers.forEach(clearInterval);
    await lockClient.end().catch(() => {});
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

await main();
