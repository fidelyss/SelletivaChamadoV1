import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db";
import { processInboundEmail, stripQuotedText, type InboundEmail } from "../src/modules/email/inbound";
import { PNG_1X1, resetDb, type Fixture } from "./helpers";

let fx: Fixture;
let seq = 0;
const mail = (over: Partial<InboundEmail>): InboundEmail => ({
  internetMessageId: `<teste-${++seq}@selletiva.local>`,
  fromEmail: "maria@selletiva.local",
  fromName: "Maria Souza",
  subject: "",
  bodyText: "",
  ...over,
});

beforeEach(async () => {
  fx = await resetDb();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("e-mail vira chamado (padrão de tags no assunto)", () => {
  it("[SMART] cai na fila SMART, com protocolo, responsável padrão e confirmações", async () => {
    const r = await processInboundEmail(
      mail({ subject: "[SMART] Erro ao salvar proposta", bodyText: "Aparece 'erro inesperado'." }),
    );
    expect(r).toMatchObject({ outcome: "created", queueKey: "SMART", ticketNumber: 1 });

    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: r.ticketId! } });
    expect(t.title).toBe("Erro ao salvar proposta");
    expect(t.channel).toBe("EMAIL");
    expect(t.assigneeId).toBe(fx.users.agent.id);
    expect(t.departmentId).toBe(fx.departments.financeiro.id);
    expect(t.responsibleName).toBe("Maria Souza");
    expect(t.missingInfo).toBe(true); // faltam "desde quando" e "como está executando"
    expect(t.firstResponseDueAt).not.toBeNull();

    const out = await prisma.emailMessage.findMany({ where: { direction: "OUTBOUND", ticketId: t.id } });
    expect(out.map((o) => o.toEmails[0]).sort()).toEqual(["agente@selletiva.local", "maria@selletiva.local"]);
    expect(out.find((o) => o.toEmails[0] === "maria@selletiva.local")?.subject).toContain("[#CH-000001]");
  });

  it.each([
    ["[relatório] não abre", "RELATORIO"],
    ['"automação" parou', "AUTOMACAO"],
    ["(rpa) robô de boletos", "AUTOMACAO"],
    ["[SISTEMA] tela branca", "SMART"],
    ["Impressora sem toner", "TRIAGEM"],
  ])("%s -> %s", async (subject, queueKey) => {
    const r = await processInboundEmail(mail({ subject, bodyText: "detalhes" }));
    expect(r.queueKey).toBe(queueKey);
  });

  it("lê os campos do modelo no corpo (departamento, responsável, evidências, prioridade)", async () => {
    const r = await processInboundEmail(
      mail({
        subject: "[SMART] Comissão zerada",
        bodyText: [
          "Departamento: TI",
          "Responsável: Fulano de Tal",
          "Quando aconteceu: 26/11/2026 12:00",
          "Desde quando: hoje ao meio-dia",
          "Como está executando: Comissões > Gerar",
          "Seguradora: Porto Seguro",
          "Prioridade: Urgente",
        ].join("\n"),
      }),
    );
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: r.ticketId! } });
    expect(t.departmentId).toBe(fx.departments.ti.id);
    expect(t.responsibleName).toBe("Fulano de Tal");
    expect(t.occurredAt?.toISOString()).toBe("2026-11-26T15:00:00.000Z");
    expect(t.since).toBe("hoje ao meio-dia");
    expect(t.insurer).toBe("Porto Seguro");
    expect(t.priority).toBe("URGENT");
    expect(t.missingInfo).toBe(false);
  });

  it("remetente novo é cadastrado automaticamente como solicitante", async () => {
    const r = await processInboundEmail(mail({ fromEmail: "Novo.Usuario@Selletiva.local", fromName: "Novo Usuário", subject: "[SMART] x" }));
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: r.ticketId! }, include: { requester: true } });
    expect(t.requester.email).toBe("novo.usuario@selletiva.local");
    expect(t.requester.role).toBe("REQUESTER");
    expect(t.missingInfo).toBe(true); // sem departamento
  });
});

describe("respostas e encadeamento", () => {
  it("RE: [#CH-000001] vira comentário (sem o histórico citado) e volta para atendimento", async () => {
    const first = await processInboundEmail(mail({ subject: "[SMART] Erro", bodyText: "erro" }));
    await prisma.ticket.update({ where: { id: first.ticketId! }, data: { status: "WAITING_USER" } });

    const reply = await processInboundEmail(
      mail({
        subject: "RE: [#CH-000001] Recebemos seu chamado: Erro",
        bodyText: "Segue o print solicitado.\n\nDe: TI Selletiva\nEnviado: hoje\nAssunto: ...",
      }),
    );
    expect(reply).toMatchObject({ outcome: "commented", ticketId: first.ticketId });
    const comments = await prisma.ticketComment.findMany({ where: { ticketId: first.ticketId! } });
    expect(comments).toHaveLength(1);
    expect(comments[0]!.body).toBe("Segue o print solicitado.");
    expect(comments[0]!.channel).toBe("EMAIL");
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: first.ticketId! } });
    expect(t.status).toBe("IN_PROGRESS");
    expect(await prisma.ticket.count()).toBe(1);
  });

  it("mesma conversa do Outlook (conversationId) também vira comentário", async () => {
    const first = await processInboundEmail(mail({ subject: "[SMART] Erro", conversationId: "conv-1" }));
    const reply = await processInboundEmail(mail({ subject: "RE: Erro", conversationId: "conv-1", bodyText: "mais detalhes" }));
    expect(reply).toMatchObject({ outcome: "commented", ticketId: first.ticketId });
  });

  it("terceiro não comenta no chamado de outra pessoa: abre um chamado novo", async () => {
    await processInboundEmail(mail({ subject: "[SMART] Erro" }));
    const r = await processInboundEmail(
      mail({ fromEmail: "joao@selletiva.local", fromName: "João Lima", subject: "RE: [#CH-000001] Erro" }),
    );
    expect(r).toMatchObject({ outcome: "created", ticketNumber: 2 });
  });

  it("técnico pode responder por e-mail (vira resposta pública)", async () => {
    const first = await processInboundEmail(mail({ subject: "[SMART] Erro" }));
    const r = await processInboundEmail(
      mail({ fromEmail: "agente@selletiva.local", subject: "RE: [#CH-000001] Erro", bodyText: "Corrigido, pode testar?" }),
    );
    expect(r.outcome).toBe("commented");
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: first.ticketId! } });
    expect(t.firstResponseAt).not.toBeNull();
    expect(t.status).toBe("IN_PROGRESS");
  });
});

describe("proteções", () => {
  it("e-mail duplicado (mesmo Message-ID) é processado uma vez só", async () => {
    const m = mail({ subject: "[SMART] Erro" });
    expect((await processInboundEmail(m)).outcome).toBe("created");
    expect((await processInboundEmail(m)).outcome).toBe("duplicate");
    expect(await prisma.ticket.count()).toBe(1);
  });

  it.each([
    [{ subject: "Resposta automática: Ausente até segunda" }, "auto-reply"],
    [{ subject: "Automatic reply: Out of office" }, "auto-reply"],
    [{ subject: "[SMART] x", headers: { "Auto-Submitted": "auto-replied" } }, "auto-submitted"],
    [{ subject: "[SMART] x", fromEmail: "mailer-daemon@selletiva.local" }, "system-sender"],
    [{ subject: "[SMART] x", fromEmail: "chamados.ti@selletiva.local" }, "own-mailbox"],
  ])("ignora %j", async (over, reason) => {
    const r = await processInboundEmail(mail(over as Partial<InboundEmail>));
    expect(r).toMatchObject({ outcome: "ignored", reason });
    expect(await prisma.ticket.count()).toBe(0);
  });

  it("salva anexos permitidos, recusa executáveis e reescreve imagens coladas (cid)", async () => {
    const r = await processInboundEmail(
      mail({
        subject: "[SMART] Tela com erro",
        bodyHtml: '<p>Veja o print</p><img src="cid:img001@01DB">',
        attachments: [
          { fileName: "image001.png", mimeType: "image/png", content: PNG_1X1, contentId: "<img001@01DB>", isInline: true },
          { fileName: "virus.exe", mimeType: "application/octet-stream", content: Buffer.from("MZ"), isInline: false },
        ],
      }),
    );
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: r.ticketId! }, include: { attachments: true } });
    expect(t.attachments).toHaveLength(1);
    expect(t.descriptionHtml).toContain(`/api/attachments/${t.attachments[0]!.id}`);
    expect(t.description).toContain("Anexos não aceitos: virus.exe");
  });
});

describe("stripQuotedText", () => {
  it("corta histórico em português e inglês", () => {
    expect(stripQuotedText("Ok!\n\nEm qui., 26 de nov. de 2026 às 10:00, TI escreveu:\n> antigo")).toBe("Ok!");
    expect(stripQuotedText("Done\n-----Original Message-----\nold")).toBe("Done");
    expect(stripQuotedText("Sem histórico")).toBe("Sem histórico");
  });
});
