import { randomUUID } from "node:crypto";
import { prisma } from "../../db";
import { env } from "../../env";

/**
 * Caixa de saída: a API só registra o e-mail; o worker envia pela Graph (ou marca como
 * SIMULATED quando a caixa ainda não está configurada — útil em dev e homologação).
 */
export async function queueEmail(opts: {
  to: string[];
  subject: string;
  html: string;
  ticketId?: string | null;
  /** id Graph da mensagem original: envia como resposta no mesmo fio do Outlook */
  replyToGraphId?: string | null;
}): Promise<void> {
  const to = [...new Set(opts.to.map((e) => e.trim().toLowerCase()).filter(Boolean))].filter(
    (e) => e !== env.MAILBOX_ADDRESS.toLowerCase(),
  );
  if (to.length === 0) return;
  await prisma.emailMessage.create({
    data: {
      internetMessageId: `outbox:${randomUUID()}`,
      direction: "OUTBOUND",
      status: "PENDING",
      ticketId: opts.ticketId ?? null,
      fromEmail: env.MAILBOX_ADDRESS || "chamados@localhost",
      toEmails: to,
      subject: opts.subject,
      bodyHtml: opts.html,
      replyToGraphId: opts.replyToGraphId ?? null,
    },
  });
}
