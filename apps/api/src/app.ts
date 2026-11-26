import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyServerOptions } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE, triageRequestSchema } from "@selletiva/shared";
import { authRoutes } from "./auth/routes";
import { isStaff, loadUser, requireUser } from "./auth/session";
import { prisma } from "./db";
import { env } from "./env";
import { HttpError } from "./lib/errors";
import { realtimeBus, type RealtimeEvent } from "./lib/realtime";
import { adminRoutes } from "./modules/admin/routes";
import { triage } from "./modules/ai/triage";
import { attachmentRoutes } from "./modules/attachments/routes";
import { catalogRoutes } from "./modules/queues/routes";
import { reportRoutes } from "./modules/reports/routes";
import { ticketRoutes } from "./modules/tickets/routes";

export async function buildApp(opts: FastifyServerOptions = {}) {
  const app = Fastify({
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
    logger: opts.logger ?? {
      level: env.isProd ? "info" : "debug",
      redact: ["req.headers.cookie", "req.headers.authorization"],
    },
    ...opts,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cookie, { secret: env.SESSION_SECRET });
  await app.register(rateLimit, { max: 600, timeWindow: "1 minute" });
  await app.register(multipart, {
    limits: { fileSize: MAX_ATTACHMENT_BYTES, files: MAX_ATTACHMENTS_PER_MESSAGE, fields: 10 },
  });

  app.decorateRequest("user", null);
  app.addHook("onRequest", async (req) => {
    req.user = await loadUser(req);
  });

  app.setErrorHandler((err, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        message: "Verifique os campos informados",
        issues: err.validation.map((v) => ({ path: v.instancePath.replace(/^\//, "").replace(/\//g, "."), message: v.message })),
      });
    }
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ message: err.message, details: err.details });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) {
      return reply
        .code(status)
        .send({ message: status === 429 ? "Muitas tentativas. Aguarde um pouco." : (err as Error).message });
    }
    req.log.error({ err }, "Erro não tratado");
    return reply.code(500).send({ message: "Erro interno. Tente novamente em instantes." });
  });

  app.get("/api/health", async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, time: new Date().toISOString() };
  });

  await app.register(authRoutes, { prefix: "/api/auth" });
  await app.register(catalogRoutes, { prefix: "/api" });
  await app.register(ticketRoutes, { prefix: "/api/tickets" });
  await app.register(attachmentRoutes, { prefix: "/api/attachments" });
  await app.register(reportRoutes, { prefix: "/api/reports" });
  await app.register(adminRoutes, { prefix: "/api/admin" });

  app.post(
    "/api/ai/triage",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { body: triageRequestSchema } },
    async (req) => {
      requireUser(req);
      return triage(req.body.text);
    },
  );

  /** Tempo real (Server-Sent Events): as abas e o chamado aberto se atualizam sozinhos. */
  app.get("/api/events", async (req, reply) => {
    const user = requireUser(req);
    const staff = isStaff(user);
    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    reply.raw.write("retry: 5000\n: conectado\n\n");

    const onEvent = (ev: RealtimeEvent) => {
      if (!staff && (ev.requesterId !== user.id || ev.internal)) return;
      reply.raw.write(`data: ${JSON.stringify(ev)}\n\n`);
    };
    realtimeBus.on("event", onEvent);
    const ping = setInterval(() => reply.raw.write(": ping\n\n"), 25_000);
    req.raw.on("close", () => {
      clearInterval(ping);
      realtimeBus.off("event", onEvent);
    });
  });

  return app;
}
