import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { resolveEvidenceConfig, STAFF_ROLES } from "@selletiva/shared";
import { prisma } from "../../db";
import { env } from "../../env";
import { isStaff, requireStaff, requireUser } from "../../auth/session";

/** Catálogos usados pelo portal e pelo painel (somente leitura). */
export const catalogRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/meta", async () => ({
    appName: "Selletiva Chamados",
    aiEnabled: env.aiConfigured,
    mailboxConfigured: env.mailboxConfigured,
    mailboxAddress: env.MAILBOX_ADDRESS || null,
    devLogin: env.devLoginEnabled,
  }));

  app.get("/queues", async (req) => {
    const user = requireUser(req);
    const staff = isStaff(user);
    const queues = await prisma.queue.findMany({
      where: { active: true },
      include: {
        categories: { where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } },
        aliases: staff ? { select: { alias: true }, orderBy: { alias: "asc" } } : false,
        defaultAssignee: staff ? { select: { id: true, name: true } } : false,
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return queues.map((q) => ({
      id: q.id,
      key: q.key,
      name: q.name,
      description: q.description,
      color: q.color,
      icon: q.icon,
      isDefault: q.isDefault,
      sortOrder: q.sortOrder,
      evidenceConfig: resolveEvidenceConfig(q.evidenceConfig),
      categories: q.categories,
      ...(staff
        ? {
            aliases: "aliases" in q && Array.isArray(q.aliases) ? q.aliases.map((a) => a.alias) : [],
            defaultAssignee: "defaultAssignee" in q ? q.defaultAssignee : null,
          }
        : {}),
    }));
  });

  app.get("/departments", async (req) => {
    requireUser(req);
    return prisma.department.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  });

  app.get("/staff", async (req) => {
    requireStaff(req);
    return prisma.user.findMany({
      where: { active: true, role: { in: [...STAFF_ROLES] } },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: "asc" },
    });
  });
};
