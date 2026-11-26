import {
  isAllowedAttachment,
  MAX_ATTACHMENT_BYTES,
  parseBodyFields,
  parseBrazilianDateTime,
  parsePriority,
  routeSubject,
} from "@selletiva/shared";
import { prisma } from "../../db";
import { env } from "../../env";
import { isStaff } from "../../auth/session";
import { htmlToText, sanitizeEmailHtml } from "../../lib/html";
import { saveBuffer } from "../../lib/storage";
import { resolveMime, sanitizeFileName } from "../attachments/routes";
import { getRouting } from "../queues/aliasIndex";
import { addComment, computeMissingInfo, createTicket } from "../tickets/service";
import { upsertUserFromProfile, type DirectoryProfile } from "../users/service";

export interface InboundAttachment {
  fileName: string;
  mimeType: string;
  content: Buffer;
  contentId?: string | null;
  isInline: boolean;
}

export interface InboundEmail {
  internetMessageId: string;
  conversationId?: string | null;
  graphMessageId?: string | null;
  fromEmail: string;
  fromName?: string | null;
  toEmails?: string[];
  subject: string;
  bodyHtml?: string | null;
  bodyText?: string | null;
  /** Só a parte nova da mensagem (sem o histórico citado) — fornecido pela Graph */
  uniqueBodyHtml?: string | null;
  headers?: Record<string, string>;
  attachments?: InboundAttachment[];
}

export type InboundOutcome = "created" | "commented" | "ignored" | "duplicate";

export interface InboundResult {
  outcome: InboundOutcome;
  reason?: string;
  ticketId?: string;
  ticketNumber?: number;
  queueKey?: string;
}

export interface InboundDeps {
  /** Busca nome/departamento do remetente no Entra ID (Graph). */
  lookupDirectoryUser?: (email: string) => Promise<DirectoryProfile | null>;
}

const AUTO_REPLY_SUBJECT =
  /^(resposta autom[aá]tica|automatic reply|auto(matic)?[- ]?reply|out of office|aus[eê]ncia|fora do escrit[oó]rio|undeliverable|n[aã]o foi poss[ií]vel entregar|delivery status notification)/i;
const SYSTEM_SENDER = /^(mailer-daemon|postmaster|no-?reply|nao-?responda|naoresponda|do-not-reply)@/i;

export function ignoreReason(mail: InboundEmail): string | null {
  const from = mail.fromEmail.trim().toLowerCase();
  if (env.MAILBOX_ADDRESS && from === env.MAILBOX_ADDRESS.toLowerCase()) return "own-mailbox";
  if (SYSTEM_SENDER.test(from)) return "system-sender";
  const h = Object.fromEntries(Object.entries(mail.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  if (h["auto-submitted"] && h["auto-submitted"].toLowerCase() !== "no") return "auto-submitted";
  if (/^(bulk|junk|list|auto_reply)$/i.test(h["precedence"] ?? "")) return "bulk";
  if (h["x-autoreply"] || h["x-autorespond"]) return "auto-reply";
  if (AUTO_REPLY_SUBJECT.test(mail.subject.trim())) return "auto-reply";
  if (env.allowedSenderDomains.length) {
    const domain = from.split("@")[1] ?? "";
    if (!env.allowedSenderDomains.includes(domain)) return "domain-not-allowed";
  }
  return null;
}

/** Remove o histórico citado ("De: ... Enviado: ...", "Em ... escreveu:") de respostas em texto. */
export function stripQuotedText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const cut = lines.findIndex((l) =>
    /^\s*(De|From|Enviado|Sent)\s*:|^\s*(Em|On)\s.+(escreveu|wrote)\s*:?\s*$|^\s*-{2,}\s*(Mensagem original|Original Message)|^\s*_{8,}\s*$|^>/i.test(
      l,
    ),
  );
  return (cut >= 0 ? lines.slice(0, cut) : lines).join("\n").trim();
}

function rewriteCidImages(html: string, cidMap: Map<string, string>): string {
  if (cidMap.size === 0) return html;
  return html.replace(/src\s*=\s*(["'])cid:([^"']+)\1/gi, (whole, q: string, cid: string) => {
    const id = cidMap.get(cid.replace(/^<|>$/g, "").toLowerCase());
    return id ? `src=${q}/api/attachments/${id}${q}` : whole;
  });
}

async function saveEmailAttachments(list: InboundAttachment[] | undefined, uploaderId: string) {
  const ids: string[] = [];
  const cidMap = new Map<string, string>();
  const skipped: string[] = [];
  for (const a of list ?? []) {
    const fileName = sanitizeFileName(a.fileName);
    const mimeType = resolveMime(a.mimeType, fileName);
    if (!isAllowedAttachment(mimeType) || a.content.length === 0 || a.content.length > MAX_ATTACHMENT_BYTES) {
      skipped.push(fileName);
      continue;
    }
    const stored = await saveBuffer(a.content);
    const att = await prisma.attachment.create({
      data: {
        uploaderId,
        fileName,
        mimeType,
        ...stored,
        isInline: a.isInline,
        contentId: a.contentId ?? null,
      },
    });
    ids.push(att.id);
    if (a.contentId) cidMap.set(a.contentId.replace(/^<|>$/g, "").toLowerCase(), att.id);
  }
  return { ids, cidMap, skipped };
}

async function matchDepartment(name: string | undefined): Promise<string | null> {
  if (!name?.trim()) return null;
  const dep = await prisma.department.findFirst({
    where: { name: { equals: name.trim(), mode: "insensitive" }, active: true },
  });
  return dep?.id ?? null;
}

/**
 * Processa um e-mail recebido na caixa de chamados.
 * Usado pelo worker (Graph) e pelo simulador de e-mail do admin.
 */
export async function processInboundEmail(mail: InboundEmail, deps: InboundDeps = {}): Promise<InboundResult> {
  const internetMessageId = mail.internetMessageId.trim();
  const fromEmail = mail.fromEmail.trim().toLowerCase();

  // 1) Deduplicação: o registro é criado antes do processamento (unique protege contra corrida)
  let record;
  try {
    record = await prisma.emailMessage.create({
      data: {
        internetMessageId,
        conversationId: mail.conversationId ?? null,
        graphMessageId: mail.graphMessageId ?? null,
        direction: "INBOUND",
        fromEmail,
        fromName: mail.fromName ?? null,
        toEmails: mail.toEmails ?? [],
        subject: mail.subject.slice(0, 500),
        outcome: "processing",
      },
    });
  } catch (err) {
    // P2002 = violação de unicidade: este Message-ID já foi processado
    if ((err as { code?: string }).code !== "P2002") throw err;
    const existing = await prisma.emailMessage.findUnique({ where: { internetMessageId } });
    return { outcome: "duplicate", ticketId: existing?.ticketId ?? undefined };
  }

  const finish = async (data: { outcome: string; ticketId?: string | null }) => {
    await prisma.emailMessage.update({
      where: { id: record.id },
      data: { outcome: data.outcome, ticketId: data.ticketId ?? null, processedAt: new Date() },
    });
  };

  try {
    // 2) Filtros anti-loop / remetentes de sistema
    const reason = ignoreReason(mail);
    if (reason) {
      await finish({ outcome: `ignored:${reason}` });
      return { outcome: "ignored", reason };
    }

    // 3) Remetente -> usuário (com departamento do Entra ID quando disponível)
    const profile = (await deps.lookupDirectoryUser?.(fromEmail).catch(() => null)) ?? null;
    const user = await upsertUserFromProfile({
      email: fromEmail,
      name: profile?.name ?? mail.fromName,
      department: profile?.department,
      jobTitle: profile?.jobTitle,
      entraOid: profile?.entraOid,
    });
    if (!user.active) {
      await finish({ outcome: "ignored:inactive-user" });
      return { outcome: "ignored", reason: "inactive-user" };
    }
    const actor = { id: user.id, name: user.name, role: user.role };

    const { index, defaultQueueId } = await getRouting();
    const routing = routeSubject(mail.subject, index);
    const fullHtml = mail.bodyHtml ?? null;
    const fullText = (mail.bodyText ?? (fullHtml ? htmlToText(fullHtml) : "")).trim();

    // 4) Resposta a um chamado existente? (referência no assunto ou mesma conversa do Outlook)
    let target = routing.ticketNumber
      ? await prisma.ticket.findUnique({ where: { number: routing.ticketNumber } })
      : null;
    if (!target && mail.conversationId) {
      const prev = await prisma.emailMessage.findFirst({
        where: { conversationId: mail.conversationId, ticketId: { not: null }, id: { not: record.id } },
        orderBy: { createdAt: "desc" },
      });
      if (prev?.ticketId) target = await prisma.ticket.findUnique({ where: { id: prev.ticketId } });
    }

    if (target && (target.requesterId === user.id || isStaff(user))) {
      const replyHtml = mail.uniqueBodyHtml ?? fullHtml;
      const replyText = mail.uniqueBodyHtml ? htmlToText(mail.uniqueBodyHtml) : stripQuotedText(fullText);
      const { ids, cidMap } = await saveEmailAttachments(mail.attachments, user.id);
      await addComment(
        target.id,
        {
          body: replyText || "(mensagem sem texto)",
          bodyHtml: replyHtml ? rewriteCidImages(sanitizeEmailHtml(replyHtml), cidMap) : null,
          attachmentIds: ids,
        },
        actor,
        "EMAIL",
      );
      await finish({ outcome: "commented", ticketId: target.id });
      return { outcome: "commented", ticketId: target.id, ticketNumber: target.number };
    }

    // 5) Novo chamado
    const queueId = routing.queueId ?? defaultQueueId;
    if (!queueId) throw new Error("Nenhuma fila ativa cadastrada");
    const queue = await prisma.queue.findUniqueOrThrow({ where: { id: queueId } });

    const fields = parseBodyFields(fullText);
    const departmentId = (await matchDepartment(fields.department)) ?? user.departmentId;
    const occurredIso = parseBrazilianDateTime(fields.occurredAt);
    const evidence = {
      occurredAt: occurredIso ? new Date(occurredIso) : null,
      since: fields.since ?? (fields.occurredAt && !occurredIso ? fields.occurredAt : null),
      stepsTaken: fields.stepsTaken ?? null,
      previousBehavior: fields.previousBehavior ?? null,
      module: fields.module ?? null,
      insurer: fields.insurer ?? null,
      broker: fields.broker ?? null,
    };
    const responsibleName = fields.responsibleName ?? user.name;
    const missing = computeMissingInfo(queue.evidenceConfig, { departmentId, responsibleName, ...evidence });

    const { ids, cidMap, skipped } = await saveEmailAttachments(mail.attachments, user.id);
    let description = fullText || "(e-mail sem texto)";
    if (skipped.length) description += `\n\n[Anexos não aceitos: ${skipped.join(", ")}]`;

    const ticket = await createTicket({
      title: routing.title,
      description,
      descriptionHtml: fullHtml ? rewriteCidImages(sanitizeEmailHtml(fullHtml), cidMap) : null,
      queueId: queue.id,
      priority: parsePriority(fields.priority) ?? "MEDIUM",
      channel: "EMAIL",
      requesterId: user.id,
      responsibleName,
      departmentId,
      evidence,
      missingInfo: missing.length > 0,
      attachmentIds: ids,
      actorId: user.id,
      replyToGraphId: mail.graphMessageId ?? null,
    });
    await finish({ outcome: "created", ticketId: ticket.id });
    return { outcome: "created", ticketId: ticket.id, ticketNumber: ticket.number, queueKey: queue.key };
  } catch (err) {
    // Se nenhum chamado foi gerado, apaga o registro para a próxima leitura tentar de novo
    const current = await prisma.emailMessage.findUnique({ where: { id: record.id } });
    if (current?.ticketId) {
      await finish({ outcome: "created-with-errors", ticketId: current.ticketId });
    } else {
      await prisma.emailMessage.delete({ where: { id: record.id } }).catch(() => {});
    }
    throw err;
  }
}
