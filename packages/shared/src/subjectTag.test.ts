import { describe, expect, it } from "vitest";
import {
  buildAliasIndex,
  buildOutgoingSubject,
  EMPTY_SUBJECT_TITLE,
  extractTicketNumber,
  formatProtocol,
  routeSubject,
} from "./subjectTag";
import { normalizeTag } from "./text";

const aliases = buildAliasIndex([
  { id: "q-smart", key: "SMART", aliases: ["SISTEMA", "Sistemas", "Selletiva Smart"] },
  { id: "q-rel", key: "RELATORIO", aliases: ["Relatório", "RELATORIOS", "REPORT"] },
  { id: "q-auto", key: "AUTOMACAO", aliases: ["Automação", "ROBO", "RPA"] },
]);

describe("normalizeTag", () => {
  it("remove acentos, espaços e pontuação", () => {
    expect(normalizeTag("Relatório")).toBe("RELATORIO");
    expect(normalizeTag(" automação ")).toBe("AUTOMACAO");
    expect(normalizeTag("Selletiva Smart")).toBe("SELLETIVASMART");
    expect(normalizeTag("rpa-01")).toBe("RPA01");
  });
});

describe("routeSubject — padrão herdado [SMART]", () => {
  it.each([
    ["[SMART] Relatório de comissão não carrega", "q-smart", "Relatório de comissão não carrega"],
    ["[smart] erro ao salvar proposta", "q-smart", "erro ao salvar proposta"],
    ["[Smart]erro colado", "q-smart", "erro colado"],
    ["[ smart ]   erro com espaços", "q-smart", "erro com espaços"],
    ['"SMART" erro no login', "q-smart", "erro no login"],
    ["“Smart” aspas curvas do Outlook", "q-smart", "aspas curvas do Outlook"],
    ["'smart' aspas simples", "q-smart", "aspas simples"],
    ["(SMART) parênteses", "q-smart", "parênteses"],
    ["{SMART} chaves", "q-smart", "chaves"],
    ["<SMART> sinais", "q-smart", "sinais"],
    ["[SISTEMA] alias da fila Smart", "q-smart", "alias da fila Smart"],
    ["[Selletiva Smart] nome completo", "q-smart", "nome completo"],
    ["Erro na cotação [SMART]", "q-smart", "Erro na cotação"],
  ])("%s", (subject, queueId, title) => {
    const r = routeSubject(subject, aliases);
    expect(r.queueId).toBe(queueId);
    expect(r.title).toBe(title);
  });
});

describe("routeSubject — novas filas", () => {
  it.each([
    ["[RELATORIO] falta coluna seguradora", "q-rel"],
    ["[Relatório] falta coluna seguradora", "q-rel"],
    ["[relatorios] plural", "q-rel"],
    ["[AUTOMAÇÃO] robô parou", "q-auto"],
    ["[automacao] robô parou", "q-auto"],
    ["(RPA) robô de boletos", "q-auto"],
  ])("%s", (subject, queueId) => {
    expect(routeSubject(subject, aliases).queueId).toBe(queueId);
  });
});

describe("routeSubject — prefixos de resposta/encaminhamento", () => {
  it("RE: [SMART] marca como resposta e limpa o título", () => {
    const r = routeSubject("RE: [SMART] erro no cálculo", aliases);
    expect(r.queueId).toBe("q-smart");
    expect(r.isReply).toBe(true);
    expect(r.title).toBe("erro no cálculo");
  });

  it("ENC: RES: [Relatório] — prefixos encadeados", () => {
    const r = routeSubject("ENC: RES: [Relatório] faltando campo", aliases);
    expect(r.queueId).toBe("q-rel");
    expect(r.title).toBe("faltando campo");
  });

  it("Fwd: Automação: — tag no formato PREFIXO:", () => {
    const r = routeSubject("Fwd: Automação: robô parado", aliases);
    expect(r.queueId).toBe("q-auto");
    expect(r.title).toBe("robô parado");
  });
});

describe("routeSubject — tag sem delimitadores", () => {
  it("SMART: no início", () => {
    const r = routeSubject("SMART: tela branca", aliases);
    expect(r.queueId).toBe("q-smart");
    expect(r.title).toBe("tela branca");
  });

  it("Smart - no início", () => {
    const r = routeSubject("Smart - tela branca", aliases);
    expect(r.queueId).toBe("q-smart");
    expect(r.title).toBe("tela branca");
  });

  it("primeira palavra em MAIÚSCULAS é removida do título", () => {
    const r = routeSubject("SMART tela branca", aliases);
    expect(r.queueId).toBe("q-smart");
    expect(r.title).toBe("tela branca");
  });

  it("primeira palavra normal roteia mas fica no título", () => {
    const r = routeSubject("Relatório de vendas não abre", aliases);
    expect(r.queueId).toBe("q-rel");
    expect(r.title).toBe("Relatório de vendas não abre");
  });

  it("matchLeadingWord=false desliga a primeira palavra", () => {
    const r = routeSubject("Relatório de vendas não abre", aliases, { matchLeadingWord: false });
    expect(r.queueId).toBeNull();
  });
});

describe("routeSubject — casos sem fila", () => {
  it("assunto sem tag conhecida -> null (vai para Triagem)", () => {
    const r = routeSubject("Impressora sem papel", aliases);
    expect(r.queueId).toBeNull();
    expect(r.title).toBe("Impressora sem papel");
  });

  it("tag desconhecida é ignorada e a próxima conhecida vale", () => {
    const r = routeSubject("[EXTERNO] [SMART] erro", aliases);
    expect(r.queueId).toBe("q-smart");
  });

  it("[SMART/RELATORIO] usa a primeira parte reconhecida", () => {
    expect(routeSubject("[SMART/RELATORIO] x", aliases).queueId).toBe("q-smart");
  });

  it("assunto vazio", () => {
    const r = routeSubject("", aliases);
    expect(r.queueId).toBeNull();
    expect(r.title).toBe(EMPTY_SUBJECT_TITLE);
    expect(routeSubject(undefined, aliases).title).toBe(EMPTY_SUBJECT_TITLE);
  });
});

describe("referência de chamado existente", () => {
  it("RE: [#CH-000123] vira resposta do chamado 123", () => {
    const r = routeSubject("RE: [#CH-000123] [SMART] erro no cálculo", aliases);
    expect(r.ticketNumber).toBe(123);
    expect(r.queueId).toBe("q-smart");
    expect(r.title).toBe("erro no cálculo");
  });

  it("aceita [CH-45] e #CH-45", () => {
    expect(extractTicketNumber("[CH-000045] dúvida")).toBe(45);
    expect(extractTicketNumber("Resposta #CH-45")).toBe(45);
    expect(extractTicketNumber("[ch 7] minúsculo")).toBe(7);
    expect(extractTicketNumber("[SMART] sem referência")).toBeNull();
  });

  it("referência não é confundida com tag", () => {
    const r = routeSubject("[#CH-000010] retorno", aliases);
    expect(r.queueId).toBeNull();
    expect(r.ticketNumber).toBe(10);
    expect(r.title).toBe("retorno");
  });

  it("assunto de saída casa com a resposta", () => {
    const out = buildOutgoingSubject(77, "Relatório não carrega");
    expect(out).toBe("[#CH-000077] Relatório não carrega");
    expect(routeSubject(`RE: ${out}`, aliases).ticketNumber).toBe(77);
    expect(formatProtocol(1)).toBe("CH-000001");
  });
});

describe("buildAliasIndex", () => {
  it("normaliza aliases e mantém a primeira fila em caso de conflito", () => {
    const idx = buildAliasIndex([
      { id: "a", key: "SMART", aliases: ["Sistema"] },
      { id: "b", key: "OUTRA", aliases: ["sistema"] },
    ]);
    expect(idx.get("SISTEMA")).toBe("a");
    expect(idx.get("OUTRA")).toBe("b");
  });
});
