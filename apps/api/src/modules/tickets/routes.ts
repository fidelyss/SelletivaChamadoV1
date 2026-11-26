import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  commentSchema,
  createTicketSchema,
  evidenceSchema,
  EVIDENCE_FIELDS,
  ticketListQuerySchema,
  updateTicketSchema,
} from "@selletiva/shared";
import { prisma, type Prisma } from "../../db";
import { requireUser } from "../../auth/session";
import { badRequest } from "../../lib/errors";
import {
  addComment,
  completeTicketInfo,
  computeMissingInfo,
  createTicket,
  getTicket,
  listTickets,
  rateTicket,
  ticketCounts,
  updateTicket,
} from "./service";

const idParams = z.object({ id: z.string().min(1) });

const FIELD_LABELS: Record<string, string> = {
  department: "Departamento",
  responsibleName: "Nome do responsável",
  ...Object.fromEntries(EVIDENCE_FIELDS.map((f) => [f.key, f.label])),
};

export const ticketRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/", { schema: { querystring: ticketListQuerySchema } }, async (req) => {
    return listTickets(req.query, requireUser(req));
  });

  app.get("/counts", async (req) => ticketCounts(requireUser(req)));

  app.get("/:id", { schema: { params: idParams } }, async (req) => getTicket(req.params.id, requireUser(req)));

  app.post("/", { schema: { body: createTicketSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const body = req.body;
    const queue = await prisma.queue.findUnique({ where: { id: body.queueId } });
    if (!queue || !queue.active) throw badRequest("Tipo de chamado inválido");
    const department = await prisma.department.findUnique({ where: { id: body.departmentId } });
    if (!department) throw badRequest("Departamento inválido");

    const evidence = {
      occurredAt: body.occurredAt ? new Date(body.occurredAt) : null,
      since: body.since,
      stepsTaken: body.stepsTaken,
      previousBehavior: body.previousBehavior,
      module: body.module,
      insurer: body.insurer,
      broker: body.broker,
    };
    const missing = computeMissingInfo(queue.evidenceConfig, {
      departmentId: body.departmentId,
      responsibleName: body.responsibleName,
      ...evidence,
    });
    if (missing.length) {
      throw badRequest(
        `Preencha os campos obrigatórios: ${missing.map((m) => FIELD_LABELS[m] ?? m).join(", ")}`,
        { missing },
      );
    }

    const ticket = await createTicket({
      title: body.title,
      description: body.description,
      queueId: queue.id,
      categoryId: body.categoryId,
      priority: body.priority,
      channel: "PORTAL",
      requesterId: user.id,
      responsibleName: body.responsibleName,
      departmentId: body.departmentId,
      evidence,
      aiSuggestion: (body.aiSuggestion ?? null) as Prisma.InputJsonValue | null,
      attachmentIds: body.attachmentIds,
    });
    reply.code(201);
    return { id: ticket.id, number: ticket.number };
  });

  app.patch("/:id", { schema: { params: idParams, body: updateTicketSchema } }, async (req) =>
    updateTicket(req.params.id, req.body, requireUser(req)),
  );

  app.post("/:id/comments", { schema: { params: idParams, body: commentSchema } }, async (req, reply) => {
    const comment = await addComment(req.params.id, req.body, requireUser(req), "PORTAL");
    reply.code(201);
    return { id: comment.id };
  });

  app.post(
    "/:id/complete",
    {
      schema: {
        params: idParams,
        body: evidenceSchema.partial().extend({
          departmentId: z.string().nullish(),
          responsibleName: z.string().trim().max(120).nullish(),
        }),
      },
    },
    async (req) => {
      const b = req.body;
      return completeTicketInfo(
        req.params.id,
        {
          ...b,
          occurredAt: b.occurredAt === undefined ? undefined : b.occurredAt ? new Date(b.occurredAt) : null,
        },
        requireUser(req),
      );
    },
  );

  app.post(
    "/:id/rate",
    {
      schema: {
        params: idParams,
        body: z.object({ score: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).nullish() }),
      },
    },
    async (req) => {
      await rateTicket(req.params.id, req.body.score, req.body.comment ?? null, requireUser(req));
      return { ok: true };
    },
  );
};
