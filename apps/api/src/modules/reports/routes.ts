import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  businessMinutesBetween,
  CHANNEL_LABELS,
  formatProtocol,
  OPEN_STATUSES,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from "@selletiva/shared";
import { prisma } from "../../db";
import { requireStaff } from "../../auth/session";
import { getCalendar } from "../tickets/sla";
import { ticketListInclude, toTicketSummary } from "../tickets/serializers";

const periodQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/** Período em horário de Brasília: from 00:00 até to 23:59:59. Padrão: últimos 30 dias. */
function resolvePeriod(q: { from?: string; to?: string }) {
  const to = q.to ? new Date(`${q.to}T23:59:59.999-03:00`) : new Date();
  const from = q.from ? new Date(`${q.from}T00:00:00-03:00`) : new Date(to.getTime() - 30 * 86400_000);
  return { from, to };
}

const avg = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);

export const reportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/dashboard", { schema: { querystring: periodQuery } }, async (req) => {
    requireStaff(req);
    const { from, to } = resolvePeriod(req.query);
    const now = new Date();
    const stalledLimit = new Date(now.getTime() - 2 * 86400_000);
    const open = { status: { in: [...OPEN_STATUSES] } };
    const created = { createdAt: { gte: from, lte: to } };
    const stalledWhere = {
      ...open,
      priority: { in: ["URGENT" as const, "IMPORTANT" as const] },
      OR: [{ status: "NEW" as const }, { lastActivityAt: { lt: stalledLimit } }],
    };

    const [
      openCount,
      newCount,
      inProgress,
      waiting,
      breachedOpen,
      stalledCount,
      createdCount,
      resolvedRows,
      byQueueCreated,
      byQueueOpen,
      byDepartment,
      byCategory,
      byAssigneeResolved,
      byAssigneeOpen,
      byChannel,
      stalled,
      queues,
      departments,
      categories,
      staff,
      monthly,
    ] = await Promise.all([
      prisma.ticket.count({ where: open }),
      prisma.ticket.count({ where: { status: "NEW" } }),
      prisma.ticket.count({ where: { status: "IN_PROGRESS" } }),
      prisma.ticket.count({ where: { status: { in: ["WAITING_USER", "WAITING_THIRD_PARTY"] } } }),
      prisma.ticket.count({ where: { ...open, resolutionDueAt: { lt: now } } }),
      prisma.ticket.count({ where: stalledWhere }),
      prisma.ticket.count({ where: created }),
      prisma.ticket.findMany({
        where: { resolvedAt: { gte: from, lte: to } },
        select: {
          createdAt: true,
          firstResponseAt: true,
          resolvedAt: true,
          resolutionDueAt: true,
          satisfaction: true,
        },
      }),
      prisma.ticket.groupBy({ by: ["queueId"], where: created, _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ["queueId"], where: open, _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ["departmentId"], where: created, _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ["categoryId"], where: created, _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ["assigneeId"], where: { resolvedAt: { gte: from, lte: to } }, _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ["assigneeId"], where: open, _count: { _all: true } }),
      prisma.ticket.groupBy({ by: ["channel"], where: created, _count: { _all: true } }),
      prisma.ticket.findMany({
        where: stalledWhere,
        include: ticketListInclude,
        orderBy: [{ priority: "asc" }, { lastActivityAt: "asc" }],
        take: 10,
      }),
      prisma.queue.findMany({ select: { id: true, key: true, name: true, color: true } }),
      prisma.department.findMany({ select: { id: true, name: true } }),
      prisma.category.findMany({ select: { id: true, name: true, queue: { select: { name: true } } } }),
      prisma.user.findMany({ where: { role: { in: ["AGENT", "MANAGER", "ADMIN"] } }, select: { id: true, name: true } }),
      prisma.$queryRaw<{ month: Date; created: bigint; resolved: bigint }[]>`
        WITH months AS (
          SELECT generate_series(date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') - interval '11 months',
                                 date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo'), interval '1 month') AS month
        )
        SELECT m.month,
          (SELECT count(*) FROM tickets t WHERE date_trunc('month', t.created_at AT TIME ZONE 'America/Sao_Paulo') = m.month) AS created,
          (SELECT count(*) FROM tickets t WHERE date_trunc('month', t.resolved_at AT TIME ZONE 'America/Sao_Paulo') = m.month) AS resolved
        FROM months m ORDER BY m.month`,
    ]);

    const cal = await getCalendar();
    const firstResponse = resolvedRows
      .filter((r) => r.firstResponseAt)
      .map((r) => businessMinutesBetween(r.createdAt, r.firstResponseAt!, cal));
    const resolution = resolvedRows.map((r) => businessMinutesBetween(r.createdAt, r.resolvedAt!, cal));
    const withDue = resolvedRows.filter((r) => r.resolutionDueAt);
    const slaMet = withDue.filter((r) => r.resolvedAt! <= r.resolutionDueAt!).length;
    const ratings = resolvedRows.map((r) => r.satisfaction).filter((s): s is number => s != null);

    const depById = new Map(departments.map((d) => [d.id, d.name]));
    const catById = new Map(categories.map((c) => [c.id, `${c.queue.name} › ${c.name}`]));
    const staffById = new Map(staff.map((s) => [s.id, s.name]));
    const openByQueue = new Map(byQueueOpen.map((g) => [g.queueId, g._count._all]));
    const openByAssignee = new Map(byAssigneeOpen.map((g) => [g.assigneeId, g._count._all]));

    const assigneeIds = new Set([...byAssigneeResolved.map((g) => g.assigneeId), ...byAssigneeOpen.map((g) => g.assigneeId)]);

    return {
      period: { from, to },
      kpis: {
        open: openCount,
        new: newCount,
        inProgress,
        waiting,
        breachedOpen,
        importantStalled: stalledCount,
        createdInPeriod: createdCount,
        resolvedInPeriod: resolvedRows.length,
        avgFirstResponseMinutes: avg(firstResponse),
        avgResolutionMinutes: avg(resolution),
        slaMetRate: withDue.length ? Math.round((slaMet / withDue.length) * 100) : null,
        satisfactionAvg: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
        satisfactionCount: ratings.length,
      },
      byQueue: queues
        .map((q) => ({
          id: q.id,
          name: q.name,
          color: q.color,
          created: byQueueCreated.find((g) => g.queueId === q.id)?._count._all ?? 0,
          open: openByQueue.get(q.id) ?? 0,
        }))
        .filter((q) => q.created || q.open)
        .sort((a, b) => b.created - a.created),
      byDepartment: byDepartment
        .map((g) => ({ name: g.departmentId ? depById.get(g.departmentId) ?? "?" : "Sem departamento", count: g._count._all }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 12),
      byCategory: byCategory
        .map((g) => ({ name: g.categoryId ? catById.get(g.categoryId) ?? "?" : "Sem categoria", count: g._count._all }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      byAssignee: [...assigneeIds]
        .map((id) => ({
          name: id ? staffById.get(id) ?? "?" : "Sem responsável",
          resolved: byAssigneeResolved.find((g) => g.assigneeId === id)?._count._all ?? 0,
          open: openByAssignee.get(id) ?? 0,
        }))
        .sort((a, b) => b.resolved - a.resolved || b.open - a.open),
      byChannel: byChannel.map((g) => ({ name: CHANNEL_LABELS[g.channel], count: g._count._all })),
      monthly: monthly.map((m) => ({
        month: m.month.toISOString().slice(0, 7),
        created: Number(m.created),
        resolved: Number(m.resolved),
      })),
      stalled: stalled.map((t) => toTicketSummary(t, now)),
    };
  });

  /** Exportação CSV (abre direto no Excel em pt-BR: separador ";" e BOM UTF-8). */
  app.get("/export.csv", { schema: { querystring: periodQuery } }, async (req, reply) => {
    requireStaff(req);
    const { from, to } = resolvePeriod(req.query);
    const rows = await prisma.ticket.findMany({
      where: { createdAt: { gte: from, lte: to } },
      include: { queue: true, category: true, requester: true, assignee: true, department: true },
      orderBy: { number: "asc" },
    });
    const cal = await getCalendar();
    const fmt = (d: Date | null) =>
      d ? new Date(d.getTime() - 3 * 3600_000).toISOString().replace("T", " ").slice(0, 16) : "";
    const header = [
      "Protocolo", "Aberto em", "Canal", "Fila", "Categoria", "Assunto", "Status", "Prioridade",
      "Solicitante", "E-mail", "Departamento", "Responsável pela demanda", "Técnico",
      "Primeira resposta em", "Resolvido em", "Fechado em", "Prazo SLA", "SLA cumprido",
      "Min. úteis até 1ª resposta", "Min. úteis até solução", "Seguradora", "Corretor", "Módulo", "Avaliação",
    ];
    const esc = (v: unknown) => {
      const s = String(v ?? "").replace(/\r?\n/g, " ");
      return /[";]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = rows.map((t) =>
      [
        formatProtocol(t.number), fmt(t.createdAt), CHANNEL_LABELS[t.channel], t.queue.name, t.category?.name,
        t.title, STATUS_LABELS[t.status], PRIORITY_LABELS[t.priority], t.requester.name, t.requester.email,
        t.department?.name, t.responsibleName, t.assignee?.name, fmt(t.firstResponseAt), fmt(t.resolvedAt),
        fmt(t.closedAt), fmt(t.resolutionDueAt),
        t.resolvedAt && t.resolutionDueAt ? (t.resolvedAt <= t.resolutionDueAt ? "Sim" : "Não") : "",
        t.firstResponseAt ? businessMinutesBetween(t.createdAt, t.firstResponseAt, cal) : "",
        t.resolvedAt ? businessMinutesBetween(t.createdAt, t.resolvedAt, cal) : "",
        t.insurer, t.broker, t.module, t.satisfaction,
      ]
        .map(esc)
        .join(";"),
    );
    const csv = "﻿" + [header.join(";"), ...lines].join("\r\n");
    const name = `chamados_${req.query.from ?? "inicio"}_${req.query.to ?? "hoje"}.csv`;
    reply.header("Content-Type", "text/csv; charset=utf-8").header("Content-Disposition", `attachment; filename="${name}"`);
    return csv;
  });
};
