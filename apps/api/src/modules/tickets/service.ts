import {
  FINAL_STATUSES,
  missingEvidence,
  OPEN_STATUSES,
  resolveEvidenceConfig,
  type EvidenceKey,
  type Priority,
  type Role,
  type TicketStatus,
  type TicketView,
  type UpdateTicketInput,
} from "@selletiva/shared";
import { prisma, type Channel, type EventType, type Prisma } from "../../db";
import { badRequest, forbidden, notFound } from "../../lib/errors";
import { publish } from "../../lib/realtime";
import { isStaff } from "../../auth/session";
import { queueEmail } from "../email/outbox";
import {
  assignedEmail,
  newCommentEmail,
  staffNewTicketEmail,
  statusChangedEmail,
  ticketCreatedEmail,
} from "../email/templates";
import { attachmentSelect, ticketListInclude, toTicketSummary } from "./serializers";
import { computeSlaDates } from "./sla";

export interface Actor {
  id: string;
  name: string;
  role: Role;
}

export interface EvidenceData {
  occurredAt?: Date | null;
  since?: string | null;
  stepsTaken?: string | null;
  previousBehavior?: string | null;
  module?: string | null;
  insurer?: string | null;
  broker?: string | null;
}

export interface CreateTicketData {
  title: string;
  description: string;
  descriptionHtml?: string | null;
  queueId: string;
  categoryId?: string | null;
  priority: Priority;
  channel: Channel;
  requesterId: string;
  responsibleName?: string | null;
  departmentId?: string | null;
  evidence: EvidenceData;
  missingInfo?: boolean;
  aiSuggestion?: Prisma.InputJsonValue | null;
  aiSummary?: string | null;
  attachmentIds?: string[];
  /** Quem registrou (pode ser diferente do solicitante). Padrão: o solicitante. */
  actorId?: string | null;
  /** Para chamados vindos de e-mail: responde no mesmo fio do Outlook. */
  replyToGraphId?: string | null;
}

const ticketEmailInfo = (t: {
  id: string;
  number: number;
  title: string;
  status: TicketStatus;
  priority: Priority;
  queue: { name: string };
}) => ({ id: t.id, number: t.number, title: t.title, status: t.status, priority: t.priority, queueName: t.queue.name });

/** Campos obrigatórios do chamado que ainda estão vazios (para chamados vindos de e-mail). */
export function computeMissingInfo(
  queueEvidenceConfig: unknown,
  data: { departmentId?: string | null; responsibleName?: string | null } & EvidenceData,
): string[] {
  const cfg = resolveEvidenceConfig(queueEvidenceConfig);
  const values: Partial<Record<EvidenceKey, string | null>> = {
    occurredAt: data.occurredAt ? data.occurredAt.toISOString() : null,
    since: data.since ?? null,
    stepsTaken: data.stepsTaken ?? null,
    previousBehavior: data.previousBehavior ?? null,
    module: data.module ?? null,
    insurer: data.insurer ?? null,
    broker: data.broker ?? null,
  };
  const missing: string[] = missingEvidence(cfg, values);
  if (!data.departmentId) missing.unshift("department");
  if (!data.responsibleName?.trim()) missing.unshift("responsibleName");
  return missing;
}

async function staffRecipientsForQueue(queueId: string, assigneeId?: string | null): Promise<string[]> {
  if (assigneeId) {
    const a = await prisma.user.findUnique({ where: { id: assigneeId }, select: { email: true, active: true } });
    if (a?.active) return [a.email];
  }
  const q = await prisma.queue.findUnique({
    where: { id: queueId },
    select: { defaultAssignee: { select: { email: true, active: true } } },
  });
  return q?.defaultAssignee?.active ? [q.defaultAssignee.email] : [];
}

/* ------------------------------------------------------------------ */
/* Criação                                                             */
/* ------------------------------------------------------------------ */

export async function createTicket(data: CreateTicketData) {
  const queue = await prisma.queue.findUnique({ where: { id: data.queueId } });
  if (!queue || !queue.active) throw badRequest("Tipo de chamado (fila) inválido");
  if (data.categoryId) {
    const cat = await prisma.category.findFirst({ where: { id: data.categoryId, queueId: queue.id } });
    if (!cat) throw badRequest("Categoria não pertence a esta fila");
  }

  const now = new Date();
  const sla = await computeSlaDates(now, data.priority);
  const ev = data.evidence;

  const ticket = await prisma.$transaction(async (tx) => {
    const t = await tx.ticket.create({
      data: {
        title: data.title,
        description: data.description,
        descriptionHtml: data.descriptionHtml ?? null,
        queueId: queue.id,
        categoryId: data.categoryId ?? null,
        priority: data.priority,
        channel: data.channel,
        requesterId: data.requesterId,
        responsibleName: data.responsibleName ?? null,
        departmentId: data.departmentId ?? null,
        assigneeId: queue.defaultAssigneeId,
        occurredAt: ev.occurredAt ?? null,
        since: ev.since ?? null,
        stepsTaken: ev.stepsTaken ?? null,
        previousBehavior: ev.previousBehavior ?? null,
        module: ev.module ?? null,
        insurer: ev.insurer ?? null,
        broker: ev.broker ?? null,
        missingInfo: data.missingInfo ?? false,
        aiSummary: data.aiSummary ?? null,
        aiSuggestion: data.aiSuggestion ?? undefined,
        firstResponseDueAt: sla.firstResponseDueAt,
        resolutionDueAt: sla.resolutionDueAt,
        lastActivityAt: now,
      },
      include: { queue: true, requester: true },
    });

    if (data.attachmentIds?.length) {
      await tx.attachment.updateMany({
        where: {
          id: { in: data.attachmentIds },
          ticketId: null,
          commentId: null,
          uploaderId: data.actorId ?? data.requesterId,
        },
        data: { ticketId: t.id },
      });
    }

    await tx.ticketEvent.create({
      data: { ticketId: t.id, actorId: data.actorId ?? data.requesterId, type: "CREATED", toValue: queue.key },
    });
    return t;
  });

  await publish({
    type: "ticket.created",
    ticketId: ticket.id,
    number: ticket.number,
    queueId: ticket.queueId,
    requesterId: ticket.requesterId,
  });

  // Notificações
  const info = ticketEmailInfo(ticket);
  const created = ticketCreatedEmail(info, {
    requesterName: ticket.requester.name,
    missingInfo: ticket.missingInfo,
    viaEmail: ticket.channel === "EMAIL",
  });
  await queueEmail({
    to: [ticket.requester.email],
    subject: created.subject,
    html: created.html,
    ticketId: ticket.id,
    replyToGraphId: data.replyToGraphId,
  });
  const staffTo = await staffRecipientsForQueue(ticket.queueId, ticket.assigneeId);
  if (staffTo.length) {
    const staffMail = staffNewTicketEmail(info, {
      requesterName: ticket.requester.name,
      description: ticket.description,
    });
    await queueEmail({ to: staffTo, ...staffMail, ticketId: ticket.id });
  }

  return ticket;
}

/* ------------------------------------------------------------------ */
/* Status / atualização (somente equipe de TI)                         */
/* ------------------------------------------------------------------ */

type StatusTimestamps = Pick<
  Prisma.TicketUncheckedUpdateInput,
  "status" | "startedAt" | "firstResponseAt" | "resolvedAt" | "closedAt"
>;

export function statusEffects(
  current: {
    status: TicketStatus;
    startedAt: Date | null;
    firstResponseAt: Date | null;
    resolvedAt: Date | null;
  },
  next: TicketStatus,
  now: Date,
): StatusTimestamps {
  const d: StatusTimestamps = { status: next };
  const touch = () => {
    if (!current.firstResponseAt) d.firstResponseAt = now;
    if (!current.startedAt) d.startedAt = now;
  };
  switch (next) {
    case "IN_PROGRESS":
    case "WAITING_USER":
    case "WAITING_THIRD_PARTY":
      touch();
      if (FINAL_STATUSES.includes(current.status)) {
        d.resolvedAt = null;
        d.closedAt = null;
      }
      break;
    case "RESOLVED":
      touch();
      d.resolvedAt = now;
      d.closedAt = null;
      break;
    case "CLOSED":
      touch();
      d.closedAt = now;
      d.resolvedAt = current.resolvedAt ?? now;
      break;
    case "CANCELED":
      d.closedAt = now;
      break;
    case "NEW":
      if (FINAL_STATUSES.includes(current.status)) {
        d.resolvedAt = null;
        d.closedAt = null;
      }
      break;
  }
  return d;
}

const NOTIFY_REQUESTER_STATUSES: readonly TicketStatus[] = [
  "IN_PROGRESS",
  "WAITING_USER",
  "WAITING_THIRD_PARTY",
  "RESOLVED",
  "CLOSED",
  "CANCELED",
];

export async function updateTicket(ticketId: string, patch: UpdateTicketInput, actor: Actor) {
  if (!isStaff(actor)) throw forbidden();
  const t = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { queue: true, assignee: true, requester: true, category: true },
  });
  if (!t) throw notFound("Chamado não encontrado");

  const now = new Date();
  const data: Prisma.TicketUncheckedUpdateInput = {};
  const events: { type: EventType; fromValue?: string | null; toValue?: string | null }[] = [];

  if (patch.title !== undefined && patch.title !== t.title) {
    data.title = patch.title;
    events.push({ type: "TITLE_CHANGED", fromValue: t.title, toValue: patch.title });
  }

  if (patch.priority && patch.priority !== t.priority) {
    data.priority = patch.priority;
    Object.assign(data, await computeSlaDates(t.createdAt, patch.priority));
    events.push({ type: "PRIORITY_CHANGED", fromValue: t.priority, toValue: patch.priority });
  }

  let newQueue = t.queue;
  if (patch.queueId && patch.queueId !== t.queueId) {
    const q = await prisma.queue.findUnique({ where: { id: patch.queueId } });
    if (!q || !q.active) throw badRequest("Fila inválida");
    newQueue = q;
    data.queueId = q.id;
    events.push({ type: "QUEUE_CHANGED", fromValue: t.queue.key, toValue: q.key });
    if (t.categoryId && patch.categoryId === undefined) {
      const stillValid = await prisma.category.findFirst({ where: { id: t.categoryId, queueId: q.id } });
      if (!stillValid) data.categoryId = null;
    }
  }

  if (patch.categoryId !== undefined && patch.categoryId !== t.categoryId) {
    if (patch.categoryId) {
      const cat = await prisma.category.findFirst({ where: { id: patch.categoryId, queueId: newQueue.id } });
      if (!cat) throw badRequest("Categoria não pertence à fila do chamado");
      events.push({ type: "CATEGORY_CHANGED", fromValue: t.category?.name ?? null, toValue: cat.name });
    } else {
      events.push({ type: "CATEGORY_CHANGED", fromValue: t.category?.name ?? null, toValue: null });
    }
    data.categoryId = patch.categoryId;
  }

  let newAssignee: { id: string; name: string; email: string } | null = null;
  if (patch.assigneeId !== undefined && patch.assigneeId !== t.assigneeId) {
    if (patch.assigneeId) {
      const u = await prisma.user.findUnique({ where: { id: patch.assigneeId } });
      if (!u || !u.active || !isStaff(u)) throw badRequest("Responsável deve ser um membro ativo da TI");
      newAssignee = u;
    }
    data.assigneeId = patch.assigneeId;
    events.push({ type: "ASSIGNED", fromValue: t.assignee?.name ?? null, toValue: newAssignee?.name ?? null });
  }

  if (patch.dueAt !== undefined) {
    const due = patch.dueAt ? new Date(patch.dueAt) : null;
    if ((due?.getTime() ?? null) !== (t.dueAt?.getTime() ?? null)) {
      data.dueAt = due;
      events.push({ type: "DUE_CHANGED", fromValue: t.dueAt?.toISOString() ?? null, toValue: due?.toISOString() ?? null });
    }
  }

  const statusChanged = patch.status && patch.status !== t.status;
  if (patch.status && statusChanged) {
    Object.assign(data, statusEffects(t, patch.status, now));
    events.push({ type: "STATUS_CHANGED", fromValue: t.status, toValue: patch.status });
  }

  if (events.length === 0) return getTicket(ticketId, actor);

  data.lastActivityAt = now;
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.ticket.update({ where: { id: ticketId }, data, include: { queue: true, requester: true } });
    await tx.ticketEvent.createMany({
      data: events.map((e) => ({ ticketId, actorId: actor.id, type: e.type, fromValue: e.fromValue ?? null, toValue: e.toValue ?? null })),
    });
    return u;
  });

  await publish({
    type: "ticket.updated",
    ticketId,
    number: updated.number,
    queueId: updated.queueId,
    requesterId: updated.requesterId,
  });

  const info = ticketEmailInfo(updated);
  if (statusChanged && NOTIFY_REQUESTER_STATUSES.includes(updated.status)) {
    // "Em atendimento" só é avisado na primeira vez, para não gerar spam
    const firstStart = updated.status !== "IN_PROGRESS" || !t.startedAt;
    if (firstStart) {
      const mail = statusChangedEmail(info, { from: t.status, actorName: actor.name });
      await queueEmail({ to: [updated.requester.email], ...mail, ticketId });
    }
  }
  if (newAssignee && newAssignee.id !== actor.id) {
    const mail = assignedEmail(info, { assigneeName: newAssignee.name, actorName: actor.name });
    await queueEmail({ to: [newAssignee.email], ...mail, ticketId });
  }

  return getTicket(ticketId, actor);
}

/* ------------------------------------------------------------------ */
/* Comentários                                                         */
/* ------------------------------------------------------------------ */

export async function addComment(
  ticketId: string,
  input: { body: string; internal?: boolean; attachmentIds?: string[]; bodyHtml?: string | null },
  actor: Actor,
  channel: Channel = "PORTAL",
) {
  const t = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { queue: true, requester: true },
  });
  if (!t) throw notFound("Chamado não encontrado");
  const staff = isStaff(actor);
  if (!staff && t.requesterId !== actor.id) throw forbidden();

  const internal = staff ? Boolean(input.internal) : false;
  const now = new Date();
  const ticketData: Prisma.TicketUncheckedUpdateInput = { lastActivityAt: now };
  const events: { type: EventType; fromValue?: string; toValue?: string }[] = [
    { type: internal ? "INTERNAL_NOTE_ADDED" : "COMMENT_ADDED" },
  ];

  if (staff && !internal) {
    if (!t.firstResponseAt) ticketData.firstResponseAt = now;
    if (t.status === "NEW") {
      Object.assign(ticketData, statusEffects(t, "IN_PROGRESS", now));
      events.push({ type: "STATUS_CHANGED", fromValue: "NEW", toValue: "IN_PROGRESS" });
    }
  } else if (!staff && (t.status === "WAITING_USER" || t.status === "RESOLVED")) {
    // usuário respondeu: volta para atendimento (reabre se estava resolvido)
    Object.assign(ticketData, statusEffects(t, "IN_PROGRESS", now));
    events.push({ type: "STATUS_CHANGED", fromValue: t.status, toValue: "IN_PROGRESS" });
  }

  const comment = await prisma.$transaction(async (tx) => {
    const c = await tx.ticketComment.create({
      data: {
        ticketId,
        authorId: actor.id,
        body: input.body,
        bodyHtml: input.bodyHtml ?? null,
        internal,
        channel,
      },
    });
    if (input.attachmentIds?.length) {
      await tx.attachment.updateMany({
        where: { id: { in: input.attachmentIds }, ticketId: null, commentId: null, uploaderId: actor.id },
        data: { ticketId, commentId: c.id },
      });
    }
    await tx.ticket.update({ where: { id: ticketId }, data: ticketData });
    await tx.ticketEvent.createMany({
      data: events.map((e) => ({ ticketId, actorId: actor.id, type: e.type, fromValue: e.fromValue ?? null, toValue: e.toValue ?? null })),
    });
    return c;
  });

  await publish({
    type: "ticket.commented",
    ticketId,
    number: t.number,
    queueId: t.queueId,
    requesterId: t.requesterId,
    internal,
  });

  const info = ticketEmailInfo({ ...t, status: (ticketData.status as TicketStatus) ?? t.status });
  if (staff && !internal) {
    const mail = newCommentEmail(info, { authorName: actor.name, body: input.body, toStaff: false });
    await queueEmail({ to: [t.requester.email], ...mail, ticketId });
  } else if (!staff) {
    const to = await staffRecipientsForQueue(t.queueId, t.assigneeId);
    if (to.length) {
      const mail = newCommentEmail(info, { authorName: actor.name, body: input.body, toStaff: true });
      await queueEmail({ to, ...mail, ticketId });
    }
  }

  return comment;
}

/* ------------------------------------------------------------------ */
/* Completar informações / avaliação (solicitante)                     */
/* ------------------------------------------------------------------ */

export async function completeTicketInfo(
  ticketId: string,
  input: { departmentId?: string | null; responsibleName?: string | null } & EvidenceData,
  actor: Actor,
) {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId }, include: { queue: true } });
  if (!t) throw notFound("Chamado não encontrado");
  if (!isStaff(actor) && t.requesterId !== actor.id) throw forbidden();

  const pick = <T>(v: T | null | undefined, cur: T | null): T | null => (v === undefined ? cur : v ?? cur);
  const merged = {
    departmentId: pick(input.departmentId, t.departmentId),
    responsibleName: pick(input.responsibleName, t.responsibleName),
    occurredAt: pick(input.occurredAt, t.occurredAt),
    since: pick(input.since, t.since),
    stepsTaken: pick(input.stepsTaken, t.stepsTaken),
    previousBehavior: pick(input.previousBehavior, t.previousBehavior),
    module: pick(input.module, t.module),
    insurer: pick(input.insurer, t.insurer),
    broker: pick(input.broker, t.broker),
  };
  if (merged.departmentId) {
    const dep = await prisma.department.findUnique({ where: { id: merged.departmentId } });
    if (!dep) throw badRequest("Departamento inválido");
  }
  const missing = computeMissingInfo(t.queue.evidenceConfig, merged);

  await prisma.$transaction([
    prisma.ticket.update({
      where: { id: ticketId },
      data: { ...merged, missingInfo: missing.length > 0, lastActivityAt: new Date() },
    }),
    prisma.ticketEvent.create({ data: { ticketId, actorId: actor.id, type: "INFO_COMPLETED" } }),
  ]);
  await publish({ type: "ticket.updated", ticketId, number: t.number, queueId: t.queueId, requesterId: t.requesterId });
  return { missing };
}

export async function rateTicket(ticketId: string, score: number, comment: string | null, actor: Actor) {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!t) throw notFound("Chamado não encontrado");
  if (t.requesterId !== actor.id) throw forbidden("Só o solicitante pode avaliar o atendimento");
  if (t.status !== "RESOLVED" && t.status !== "CLOSED") throw badRequest("Avalie depois que o chamado for resolvido");
  await prisma.$transaction([
    prisma.ticket.update({ where: { id: ticketId }, data: { satisfaction: score, satisfactionComment: comment } }),
    prisma.ticketEvent.create({ data: { ticketId, actorId: actor.id, type: "SATISFACTION_RATED", toValue: String(score) } }),
  ]);
}

/* ------------------------------------------------------------------ */
/* Consulta                                                            */
/* ------------------------------------------------------------------ */

export function buildListWhere(
  q: {
    view: TicketView;
    queueId?: string;
    status?: TicketStatus;
    priority?: Priority;
    departmentId?: string;
    assigneeId?: string;
    requester?: "me";
    q?: string;
  },
  actor: Actor,
  now = new Date(),
): Prisma.TicketWhereInput {
  const and: Prisma.TicketWhereInput[] = [];
  if (!isStaff(actor)) and.push({ requesterId: actor.id });

  switch (q.view) {
    case "open":
      and.push({ status: { in: [...OPEN_STATUSES] } });
      break;
    case "closed":
      and.push({ status: { in: [...FINAL_STATUSES] } });
      break;
    case "mine":
      and.push({ assigneeId: actor.id, status: { in: [...OPEN_STATUSES] } });
      break;
    case "unassigned":
      and.push({ assigneeId: null, status: { in: [...OPEN_STATUSES] } });
      break;
    case "sla-risk": {
      const soon = new Date(now.getTime() + 2 * 3600_000);
      and.push({ status: { in: [...OPEN_STATUSES] } });
      and.push({
        OR: [
          { resolutionDueAt: { lte: soon } },
          { firstResponseAt: null, firstResponseDueAt: { lte: new Date(now.getTime() + 3600_000) } },
        ],
      });
      break;
    }
    case "all":
      break;
  }

  if (q.requester === "me") and.push({ requesterId: actor.id });

  if (q.queueId) and.push({ queueId: q.queueId });
  if (q.status) and.push({ status: q.status });
  if (q.priority) and.push({ priority: q.priority });
  if (q.departmentId) and.push({ departmentId: q.departmentId });
  if (q.assigneeId) and.push({ assigneeId: q.assigneeId });

  if (q.q) {
    const term = q.q.trim();
    const num = /^(?:#?\s*CH\s*-?\s*)?0*(\d{1,9})$/i.exec(term);
    and.push({
      OR: [
        ...(num?.[1] ? [{ number: Number(num[1]) }] : []),
        { title: { contains: term, mode: "insensitive" } },
        { description: { contains: term, mode: "insensitive" } },
        { requester: { name: { contains: term, mode: "insensitive" } } },
        { responsibleName: { contains: term, mode: "insensitive" } },
        { insurer: { contains: term, mode: "insensitive" } },
        { broker: { contains: term, mode: "insensitive" } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

export async function listTickets(
  query: Parameters<typeof buildListWhere>[0] & { page: number; pageSize: number },
  actor: Actor,
) {
  const where = buildListWhere(query, actor);
  const finalView = query.view === "closed";
  const orderBy: Prisma.TicketOrderByWithRelationInput[] = finalView
    ? [{ updatedAt: "desc" }]
    : [{ priority: "asc" }, { createdAt: "asc" }];

  const [total, rows] = await Promise.all([
    prisma.ticket.count({ where }),
    prisma.ticket.findMany({
      where,
      include: ticketListInclude,
      orderBy,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  const now = new Date();
  return { total, page: query.page, pageSize: query.pageSize, items: rows.map((r) => toTicketSummary(r, now)) };
}

/** Contadores para as abas do painel. */
export async function ticketCounts(actor: Actor) {
  if (!isStaff(actor)) throw forbidden();
  const now = new Date();
  const open = { status: { in: [...OPEN_STATUSES] } };
  const [byQueue, mine, unassigned, slaRisk, totalOpen] = await Promise.all([
    prisma.ticket.groupBy({ by: ["queueId"], where: open, _count: { _all: true } }),
    prisma.ticket.count({ where: buildListWhere({ view: "mine" }, actor, now) }),
    prisma.ticket.count({ where: buildListWhere({ view: "unassigned" }, actor, now) }),
    prisma.ticket.count({ where: buildListWhere({ view: "sla-risk" }, actor, now) }),
    prisma.ticket.count({ where: open }),
  ]);
  return {
    open: totalOpen,
    mine,
    unassigned,
    slaRisk,
    queues: Object.fromEntries(byQueue.map((g) => [g.queueId, g._count._all])),
  };
}

export async function getTicket(idOrNumber: string, actor: Actor) {
  const asNumber = /^\d+$/.test(idOrNumber) ? Number(idOrNumber) : null;
  const staff = isStaff(actor);
  const t = await prisma.ticket.findFirst({
    where: asNumber ? { number: asNumber } : { id: idOrNumber },
    include: {
      ...ticketListInclude,
      queue: { select: { id: true, key: true, name: true, color: true, icon: true, evidenceConfig: true } },
      attachments: { where: { commentId: null }, select: attachmentSelect, orderBy: { createdAt: "asc" } },
      comments: {
        where: staff ? {} : { internal: false },
        orderBy: { createdAt: "asc" },
        include: {
          author: { select: { id: true, name: true, role: true } },
          attachments: { select: attachmentSelect },
        },
      },
      events: staff
        ? { orderBy: { createdAt: "asc" }, include: { actor: { select: { id: true, name: true } } } }
        : false,
    },
  });
  if (!t) throw notFound("Chamado não encontrado");
  if (!staff && t.requesterId !== actor.id) throw notFound("Chamado não encontrado");

  const isRequester = t.requesterId === actor.id;
  return {
    ...toTicketSummary(t),
    queue: { ...t.queue, evidenceConfig: resolveEvidenceConfig(t.queue.evidenceConfig) },
    description: t.description,
    descriptionHtml: t.descriptionHtml,
    evidence: {
      occurredAt: t.occurredAt,
      since: t.since,
      stepsTaken: t.stepsTaken,
      previousBehavior: t.previousBehavior,
      module: t.module,
      insurer: t.insurer,
      broker: t.broker,
    },
    aiSummary: t.aiSummary,
    satisfactionComment: t.satisfactionComment,
    attachments: t.attachments,
    comments: t.comments.map((c) => ({
      id: c.id,
      body: c.body,
      bodyHtml: c.bodyHtml,
      internal: c.internal,
      channel: c.channel,
      createdAt: c.createdAt,
      author: c.author,
      attachments: c.attachments,
    })),
    events: staff && "events" in t && Array.isArray(t.events) ? t.events : [],
    permissions: {
      canEdit: staff,
      canComment: staff || (isRequester && t.status !== "CLOSED" && t.status !== "CANCELED"),
      canInternalNote: staff,
      canRate: isRequester && (t.status === "RESOLVED" || t.status === "CLOSED") && t.satisfaction == null,
      canCompleteInfo: (isRequester || staff) && !FINAL_STATUSES.includes(t.status),
    },
  };
}
