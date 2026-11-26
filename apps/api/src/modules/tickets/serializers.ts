import { formatProtocol, slaState } from "@selletiva/shared";
import type { Prisma } from "../../db";

export const ticketListInclude = {
  queue: { select: { id: true, key: true, name: true, color: true, icon: true } },
  category: { select: { id: true, name: true } },
  requester: { select: { id: true, name: true, email: true } },
  department: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true } },
  _count: { select: { comments: true, attachments: true } },
} satisfies Prisma.TicketInclude;

export type TicketWithList = Prisma.TicketGetPayload<{ include: typeof ticketListInclude }>;

export function toTicketSummary(t: TicketWithList, now = new Date()) {
  return {
    id: t.id,
    number: t.number,
    protocol: formatProtocol(t.number),
    title: t.title,
    status: t.status,
    priority: t.priority,
    channel: t.channel,
    queue: t.queue,
    category: t.category,
    requester: t.requester,
    responsibleName: t.responsibleName,
    department: t.department,
    assignee: t.assignee,
    missingInfo: t.missingInfo,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    lastActivityAt: t.lastActivityAt,
    firstResponseDueAt: t.firstResponseDueAt,
    resolutionDueAt: t.resolutionDueAt,
    firstResponseAt: t.firstResponseAt,
    resolvedAt: t.resolvedAt,
    closedAt: t.closedAt,
    dueAt: t.dueAt,
    satisfaction: t.satisfaction,
    sla: {
      firstResponse: slaState(t.createdAt, t.firstResponseDueAt, t.firstResponseAt, now),
      resolution: slaState(t.createdAt, t.resolutionDueAt, t.resolvedAt ?? t.closedAt, now),
    },
    counts: { comments: t._count.comments, attachments: t._count.attachments },
  };
}

export type TicketSummary = ReturnType<typeof toTicketSummary>;

export const attachmentSelect = {
  id: true,
  fileName: true,
  mimeType: true,
  size: true,
  isInline: true,
  createdAt: true,
} satisfies Prisma.AttachmentSelect;
