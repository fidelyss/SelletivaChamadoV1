import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { prisma } from "../src/db";
import { processInboundEmail } from "../src/modules/email/inbound";
import { loginAs, multipartBody, PNG_1X1, resetDb, type Fixture } from "./helpers";

let app: FastifyInstance;
let fx: Fixture;

beforeAll(async () => {
  app = await buildApp({ logger: false });
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  fx = await resetDb();
});

const validTicket = () => ({
  title: "Relatório de comissões não carrega",
  // caracteres fora do Latin-1 (→, emoji) garantem que o banco está em UTF-8
  description: "Fica carregando e não abre o relatório → tela branca 🚨",
  queueId: fx.queues.relatorio.id,
  categoryId: fx.category.id,
  departmentId: fx.departments.financeiro.id,
  responsibleName: "Maria Souza",
  priority: "IMPORTANT",
  since: "hoje ao meio-dia",
  stepsTaken: "Relatórios > Comissões > Gerar",
  occurredAt: "2026-11-26T12:00:00-03:00",
});

async function createAs(cookie: string, body: object = validTicket()) {
  const res = await app.inject({ method: "POST", url: "/api/tickets", headers: { cookie }, payload: body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string; number: number };
}

describe("portal do solicitante", () => {
  it("exige login", async () => {
    const res = await app.inject({ method: "GET", url: "/api/tickets" });
    expect(res.statusCode).toBe(401);
  });

  it("abre chamado com print anexado e valida campos obrigatórios", async () => {
    const cookie = await loginAs(app, fx.users.requester.id);

    const mp = multipartBody([{ name: "print.png", type: "image/png", content: PNG_1X1 }]);
    const up = await app.inject({
      method: "POST",
      url: "/api/attachments",
      headers: { cookie, "content-type": mp.contentType },
      payload: mp.payload,
    });
    expect(up.statusCode, up.body).toBe(201);
    const [att] = up.json() as { id: string }[];

    const missing = await app.inject({
      method: "POST",
      url: "/api/tickets",
      headers: { cookie },
      payload: { ...validTicket(), since: "", stepsTaken: null },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().details.missing).toEqual(expect.arrayContaining(["since", "stepsTaken"]));

    const short = await app.inject({ method: "POST", url: "/api/tickets", headers: { cookie }, payload: { ...validTicket(), title: "x" } });
    expect(short.statusCode).toBe(400);

    const created = await createAs(cookie, { ...validTicket(), attachmentIds: [att!.id] });
    expect(created.number).toBe(1);

    const detail = await app.inject({ method: "GET", url: `/api/tickets/${created.id}`, headers: { cookie } });
    const t = detail.json();
    expect(t.protocol).toBe("CH-000001");
    expect(t.status).toBe("NEW");
    expect(t.attachments).toHaveLength(1);
    expect(t.evidence.since).toBe("hoje ao meio-dia");
    expect(t.description).toContain("→ tela branca 🚨");
    expect(t.permissions).toMatchObject({ canEdit: false, canComment: true, canInternalNote: false });

    const file = await app.inject({ method: "GET", url: `/api/attachments/${att!.id}`, headers: { cookie } });
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(file.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("recusa tipo de arquivo não permitido", async () => {
    const cookie = await loginAs(app, fx.users.requester.id);
    const mp = multipartBody([{ name: "script.exe", type: "application/x-msdownload", content: Buffer.from("MZ") }]);
    const up = await app.inject({
      method: "POST",
      url: "/api/attachments",
      headers: { cookie, "content-type": mp.contentType },
      payload: mp.payload,
    });
    expect(up.statusCode).toBe(400);
  });

  it("solicitante não vê nem altera chamado de outra pessoa", async () => {
    const maria = await loginAs(app, fx.users.requester.id);
    const { id } = await createAs(maria);
    const joao = await loginAs(app, fx.users.other.id);

    expect((await app.inject({ method: "GET", url: `/api/tickets/${id}`, headers: { cookie: joao } })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: "PATCH", url: `/api/tickets/${id}`, headers: { cookie: joao }, payload: { status: "CLOSED" } }))
        .statusCode,
    ).toBe(403);
    const list = await app.inject({ method: "GET", url: "/api/tickets?view=all", headers: { cookie: joao } });
    expect(list.json().total).toBe(0);
  });
});

describe("painel da TI", () => {
  it("muda status/prioridade, registra auditoria, notifica e esconde nota interna do solicitante", async () => {
    const maria = await loginAs(app, fx.users.requester.id);
    const { id } = await createAs(maria);
    const before = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    const agent = await loginAs(app, fx.users.agent.id);

    const patch = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${id}`,
      headers: { cookie: agent },
      payload: { status: "IN_PROGRESS", priority: "URGENT", assigneeId: fx.users.agent.id },
    });
    expect(patch.statusCode, patch.body).toBe(200);
    const after = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    expect(after.firstResponseAt).not.toBeNull();
    expect(after.startedAt).not.toBeNull();
    expect(after.resolutionDueAt!.getTime()).toBeLessThan(before.resolutionDueAt!.getTime());
    const events = await prisma.ticketEvent.findMany({ where: { ticketId: id } });
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(["CREATED", "STATUS_CHANGED", "PRIORITY_CHANGED", "ASSIGNED"]));
    const mails = await prisma.emailMessage.findMany({ where: { ticketId: id, direction: "OUTBOUND" } });
    expect(mails.some((m) => m.subject.includes("Em atendimento"))).toBe(true);

    await app.inject({
      method: "POST",
      url: `/api/tickets/${id}/comments`,
      headers: { cookie: agent },
      payload: { body: "Verificar job de comissões", internal: true },
    });
    const forMaria = (await app.inject({ method: "GET", url: `/api/tickets/${id}`, headers: { cookie: maria } })).json();
    const forAgent = (await app.inject({ method: "GET", url: `/api/tickets/${id}`, headers: { cookie: agent } })).json();
    expect(forMaria.comments).toHaveLength(0);
    expect(forMaria.events).toHaveLength(0);
    expect(forAgent.comments).toHaveLength(1);
    expect(forAgent.events.length).toBeGreaterThan(0);

    // resolve -> solicitante avalia -> responde e reabre
    await app.inject({ method: "PATCH", url: `/api/tickets/${id}`, headers: { cookie: agent }, payload: { status: "RESOLVED" } });
    const rate = await app.inject({ method: "POST", url: `/api/tickets/${id}/rate`, headers: { cookie: maria }, payload: { score: 5 } });
    expect(rate.statusCode).toBe(200);
    await app.inject({
      method: "POST",
      url: `/api/tickets/${id}/comments`,
      headers: { cookie: maria },
      payload: { body: "Voltou a acontecer" },
    });
    const reopened = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    expect(reopened.status).toBe("IN_PROGRESS");
    expect(reopened.resolvedAt).toBeNull();
    expect(reopened.satisfaction).toBe(5);
  });

  it("abas: contadores, meus, não atribuídos e busca por protocolo", async () => {
    await processInboundEmail({ internetMessageId: "<a@x>", fromEmail: "maria@selletiva.local", subject: "[SMART] a", bodyText: "a" });
    await processInboundEmail({ internetMessageId: "<b@x>", fromEmail: "maria@selletiva.local", subject: "[RELATORIO] b", bodyText: "b" });
    const agent = await loginAs(app, fx.users.agent.id);

    const counts = (await app.inject({ method: "GET", url: "/api/tickets/counts", headers: { cookie: agent } })).json();
    expect(counts.open).toBe(2);
    expect(counts.mine).toBe(1);
    expect(counts.unassigned).toBe(1);
    expect(counts.queues[fx.queues.smart.id]).toBe(1);

    const mine = (await app.inject({ method: "GET", url: "/api/tickets?view=mine", headers: { cookie: agent } })).json();
    expect(mine.items.map((t: { queue: { key: string } }) => t.queue.key)).toEqual(["SMART"]);
    const search = (await app.inject({ method: "GET", url: "/api/tickets?view=all&q=CH-000002", headers: { cookie: agent } })).json();
    expect(search.items).toHaveLength(1);
    expect(search.items[0].title).toBe("b");

    const maria = await loginAs(app, fx.users.requester.id);
    expect((await app.inject({ method: "GET", url: "/api/tickets/counts", headers: { cookie: maria } })).statusCode).toBe(403);
  });
});

describe("admin", () => {
  it("cria nova aba com tag, impede tag repetida e o e-mail passa a cair nela", async () => {
    const admin = await loginAs(app, fx.users.admin.id);
    const clash = await app.inject({
      method: "POST",
      url: "/api/admin/queues",
      headers: { cookie: admin },
      payload: { key: "FINANCEIRO", name: "Financeiro", aliases: ["smart"] },
    });
    expect(clash.statusCode).toBe(409);

    const ok = await app.inject({
      method: "POST",
      url: "/api/admin/queues",
      headers: { cookie: admin },
      payload: { key: "Financeiro", name: "Sistemas financeiros", aliases: ["FIN"] },
    });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().key).toBe("FINANCEIRO");

    const test = await app.inject({
      method: "POST",
      url: "/api/admin/queues/test-subject",
      headers: { cookie: admin },
      payload: { subject: "[fin] boleto duplicado" },
    });
    expect(test.json()).toMatchObject({ queue: { key: "FINANCEIRO" }, matchedTag: "fin", title: "boleto duplicado" });

    const r = await processInboundEmail({ internetMessageId: "<fin@x>", fromEmail: "maria@selletiva.local", subject: "[FIN] boleto", bodyText: "x" });
    expect(r.queueKey).toBe("FINANCEIRO");

    const agent = await loginAs(app, fx.users.agent.id);
    const denied = await app.inject({ method: "GET", url: "/api/admin/queues", headers: { cookie: agent } });
    expect(denied.statusCode).toBe(403);
  });

  it("não permite remover o último administrador", async () => {
    const admin = await loginAs(app, fx.users.admin.id);
    const res = await app.inject({
      method: "PUT",
      url: `/api/admin/users/${fx.users.admin.id}`,
      headers: { cookie: admin },
      payload: { role: "AGENT" },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("IA, dashboard e exportação", () => {
  it("triagem funciona sem IA (heurística local)", async () => {
    const cookie = await loginAs(app, fx.users.requester.id);
    const res = await app.inject({
      method: "POST",
      url: "/api/ai/triage",
      headers: { cookie },
      payload: { text: "O relatório de comissões não carrega desde hoje" },
    });
    expect(res.statusCode).toBe(200);
    const t = res.json();
    expect(t).toMatchObject({ source: "heuristic", queueKey: "RELATORIO" });
    expect(t.title).toBe("O relatório de comissões não carrega desde hoje");
    expect(t.questions.length).toBeGreaterThan(0);
  });

  it("dashboard e CSV para a TI", async () => {
    await processInboundEmail({ internetMessageId: "<d@x>", fromEmail: "maria@selletiva.local", subject: "[SMART] a", bodyText: "a" });
    const agent = await loginAs(app, fx.users.agent.id);
    const dash = await app.inject({ method: "GET", url: "/api/reports/dashboard", headers: { cookie: agent } });
    expect(dash.statusCode, dash.body).toBe(200);
    expect(dash.json().kpis).toMatchObject({ open: 1, new: 1, createdInPeriod: 1 });
    expect(dash.json().monthly).toHaveLength(12);

    const csv = await app.inject({ method: "GET", url: "/api/reports/export.csv", headers: { cookie: agent } });
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body).toContain("Protocolo;Aberto em");
    expect(csv.body).toContain("CH-000001");
  });
});
