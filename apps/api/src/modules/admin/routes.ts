import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  categoryUpsertSchema,
  DEFAULT_SLA,
  departmentUpsertSchema,
  normalizeTag,
  PRIORITIES,
  queueUpsertSchema,
  resolveEvidenceConfig,
  routeSubject,
  simulateEmailSchema,
  userUpdateSchema,
} from "@selletiva/shared";
import { randomUUID } from "node:crypto";
import { prisma } from "../../db";
import { requireAdmin, requireStaff } from "../../auth/session";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { processInboundEmail } from "../email/inbound";
import { getRouting, invalidateRouting } from "../queues/aliasIndex";
import { invalidateCalendar } from "../tickets/sla";

const idParams = z.object({ id: z.string().min(1) });

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  /* ------------------------------- Filas ------------------------------- */

  app.get("/queues", async (req) => {
    requireAdmin(req);
    const queues = await prisma.queue.findMany({
      include: {
        aliases: { orderBy: { alias: "asc" } },
        categories: { orderBy: { name: "asc" } },
        defaultAssignee: { select: { id: true, name: true } },
        _count: { select: { tickets: true } },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return queues.map((q) => ({
      ...q,
      evidenceConfig: resolveEvidenceConfig(q.evidenceConfig),
      aliases: q.aliases.map((a) => a.alias),
      ticketCount: q._count.tickets,
    }));
  });

  const saveQueue = async (id: string | null, input: z.output<typeof queueUpsertSchema>) => {
    const aliasList = [...new Set([input.key, ...input.aliases].map((a) => a.trim()).filter(Boolean))];
    const normalized = aliasList.map((a) => ({ alias: a, normalized: normalizeTag(a) })).filter((a) => a.normalized);
    const unique = [...new Map(normalized.map((a) => [a.normalized, a])).values()];

    const clash = await prisma.queueAlias.findFirst({
      where: { normalized: { in: unique.map((a) => a.normalized) }, ...(id ? { queueId: { not: id } } : {}) },
      include: { queue: true },
    });
    if (clash) throw conflict(`A tag "${clash.alias}" já pertence à fila ${clash.queue.name}`);
    const keyClash = await prisma.queue.findFirst({ where: { key: input.key, ...(id ? { id: { not: id } } : {}) } });
    if (keyClash) throw conflict(`Já existe uma fila com a chave ${input.key}`);

    const data = {
      key: input.key,
      name: input.name,
      description: input.description,
      color: input.color,
      icon: input.icon,
      active: input.active,
      isDefault: input.isDefault,
      sortOrder: input.sortOrder,
      evidenceConfig: resolveEvidenceConfig(input.evidenceConfig),
      defaultAssigneeId: input.defaultAssigneeId,
    };

    const queue = await prisma.$transaction(async (tx) => {
      if (input.isDefault) await tx.queue.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      const q = id ? await tx.queue.update({ where: { id }, data }) : await tx.queue.create({ data });
      await tx.queueAlias.deleteMany({ where: { queueId: q.id } });
      if (unique.length) {
        await tx.queueAlias.createMany({ data: unique.map((a) => ({ queueId: q.id, alias: a.alias, normalized: a.normalized })) });
      }
      return q;
    });
    invalidateRouting();
    return queue;
  };

  app.post("/queues", { schema: { body: queueUpsertSchema } }, async (req, reply) => {
    requireAdmin(req);
    reply.code(201);
    return saveQueue(null, req.body);
  });

  app.put("/queues/:id", { schema: { params: idParams, body: queueUpsertSchema } }, async (req) => {
    requireAdmin(req);
    const existing = await prisma.queue.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound("Fila não encontrada");
    if (existing.isDefault && !req.body.isDefault) {
      const otherDefault = await prisma.queue.count({ where: { isDefault: true, id: { not: existing.id } } });
      if (!otherDefault) throw badRequest("Defina outra fila como Triagem antes de desmarcar esta");
    }
    return saveQueue(req.params.id, req.body);
  });

  /** "Testar tag": mostra para qual fila um assunto iria. */
  app.post("/queues/test-subject", { schema: { body: z.object({ subject: z.string().max(400) }) } }, async (req) => {
    requireStaff(req);
    const { index, defaultQueueId } = await getRouting();
    const r = routeSubject(req.body.subject, index);
    const queueId = r.queueId ?? defaultQueueId;
    const queue = queueId ? await prisma.queue.findUnique({ where: { id: queueId }, select: { id: true, key: true, name: true } }) : null;
    return {
      queue,
      matchedTag: r.matched?.raw ?? null,
      usedDefault: !r.queueId,
      title: r.title,
      ticketNumber: r.ticketNumber,
    };
  });

  /* ----------------------------- Categorias ---------------------------- */

  app.post("/categories", { schema: { body: categoryUpsertSchema } }, async (req, reply) => {
    requireAdmin(req);
    const dup = await prisma.category.findFirst({ where: { queueId: req.body.queueId, name: req.body.name } });
    if (dup) throw conflict("Categoria já existe nesta fila");
    reply.code(201);
    return prisma.category.create({ data: req.body });
  });

  app.put("/categories/:id", { schema: { params: idParams, body: categoryUpsertSchema } }, async (req) => {
    requireAdmin(req);
    return prisma.category.update({ where: { id: req.params.id }, data: req.body });
  });

  /* --------------------------- Departamentos --------------------------- */

  app.get("/departments", async (req) => {
    requireAdmin(req);
    return prisma.department.findMany({
      include: { _count: { select: { users: true, tickets: true } } },
      orderBy: { name: "asc" },
    });
  });

  app.post("/departments", { schema: { body: departmentUpsertSchema } }, async (req, reply) => {
    requireAdmin(req);
    const dup = await prisma.department.findFirst({ where: { name: { equals: req.body.name, mode: "insensitive" } } });
    if (dup) throw conflict("Departamento já existe");
    reply.code(201);
    return prisma.department.create({ data: req.body });
  });

  app.put("/departments/:id", { schema: { params: idParams, body: departmentUpsertSchema } }, async (req) => {
    requireAdmin(req);
    return prisma.department.update({ where: { id: req.params.id }, data: req.body });
  });

  /* ------------------------------ Usuários ----------------------------- */

  app.get("/users", { schema: { querystring: z.object({ q: z.string().optional() }) } }, async (req) => {
    requireAdmin(req);
    const q = req.query.q?.trim();
    return prisma.user.findMany({
      where: q
        ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] }
        : {},
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        jobTitle: true,
        lastLoginAt: true,
        department: { select: { id: true, name: true } },
        _count: { select: { requested: true, assigned: true } },
      },
      orderBy: [{ role: "desc" }, { name: "asc" }],
      take: 500,
    });
  });

  app.put("/users/:id", { schema: { params: idParams, body: userUpdateSchema } }, async (req) => {
    const me = requireAdmin(req);
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw notFound("Usuário não encontrado");
    const losingAdmin = target.role === "ADMIN" && ((req.body.role && req.body.role !== "ADMIN") || req.body.active === false);
    if (losingAdmin) {
      const admins = await prisma.user.count({ where: { role: "ADMIN", active: true } });
      if (admins <= 1) throw badRequest("É preciso manter pelo menos um administrador ativo");
    }
    if (target.id === me.id && req.body.active === false) throw badRequest("Você não pode desativar a si mesmo");
    const updated = await prisma.user.update({ where: { id: target.id }, data: req.body });
    if (req.body.active === false || req.body.role) await prisma.session.deleteMany({ where: { userId: target.id } });
    return updated;
  });

  /* -------------------------------- SLA -------------------------------- */

  app.get("/sla", async (req) => {
    requireAdmin(req);
    const rows = await prisma.slaPolicy.findMany();
    const holidays = await prisma.holiday.findMany({ orderBy: { date: "asc" } });
    return {
      policies: PRIORITIES.map((p) => {
        const row = rows.find((r) => r.priority === p);
        return { priority: p, ...(row ? { firstResponseMinutes: row.firstResponseMinutes, resolutionMinutes: row.resolutionMinutes } : DEFAULT_SLA[p]) };
      }),
      holidays,
    };
  });

  app.put(
    "/sla",
    {
      schema: {
        body: z.object({
          policies: z.array(
            z.object({
              priority: z.enum(PRIORITIES),
              firstResponseMinutes: z.number().int().min(5).max(60 * 600),
              resolutionMinutes: z.number().int().min(5).max(60 * 6000),
            }),
          ),
        }),
      },
    },
    async (req) => {
      requireAdmin(req);
      await prisma.$transaction(
        req.body.policies.map((p) =>
          prisma.slaPolicy.upsert({
            where: { priority: p.priority },
            create: p,
            update: { firstResponseMinutes: p.firstResponseMinutes, resolutionMinutes: p.resolutionMinutes },
          }),
        ),
      );
      return { ok: true };
    },
  );

  app.post(
    "/holidays",
    { schema: { body: z.object({ date: z.iso.date(), name: z.string().trim().min(2).max(80) }) } },
    async (req, reply) => {
      requireAdmin(req);
      invalidateCalendar();
      reply.code(201);
      return prisma.holiday.upsert({ where: { date: req.body.date }, create: req.body, update: { name: req.body.name } });
    },
  );

  app.delete("/holidays/:date", { schema: { params: z.object({ date: z.iso.date() }) } }, async (req) => {
    requireAdmin(req);
    invalidateCalendar();
    await prisma.holiday.deleteMany({ where: { date: req.params.date } });
    return { ok: true };
  });

  /* ------------------------------ E-mail ------------------------------- */

  /** Simula a chegada de um e-mail na caixa de chamados (testes e treinamento). */
  app.post("/email/simulate", { schema: { body: simulateEmailSchema } }, async (req) => {
    requireStaff(req);
    return processInboundEmail({
      internetMessageId: `<simulado-${randomUUID()}@selletiva.local>`,
      fromEmail: req.body.fromEmail,
      fromName: req.body.fromName,
      subject: req.body.subject,
      bodyText: req.body.body,
      toEmails: [],
    });
  });

  app.get(
    "/email/log",
    { schema: { querystring: z.object({ direction: z.enum(["INBOUND", "OUTBOUND"]).optional() }) } },
    async (req) => {
      requireStaff(req);
      return prisma.emailMessage.findMany({
        where: req.query.direction ? { direction: req.query.direction } : {},
        select: {
          id: true,
          direction: true,
          fromEmail: true,
          fromName: true,
          toEmails: true,
          subject: true,
          status: true,
          outcome: true,
          error: true,
          attempts: true,
          createdAt: true,
          processedAt: true,
          ticket: { select: { id: true, number: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
    },
  );

  app.get("/email/:id/preview", { schema: { params: idParams } }, async (req, reply) => {
    requireStaff(req);
    const m = await prisma.emailMessage.findUnique({ where: { id: req.params.id }, select: { bodyHtml: true } });
    if (!m?.bodyHtml) throw notFound("Sem conteúdo para pré-visualizar");
    reply
      .header("Content-Type", "text/html; charset=utf-8")
      .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src * data:; sandbox");
    return m.bodyHtml;
  });
};
