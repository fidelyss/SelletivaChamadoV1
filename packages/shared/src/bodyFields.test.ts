import { describe, expect, it } from "vitest";
import { parseBodyFields, parseBrazilianDateTime, parsePriority } from "./bodyFields";

describe("parseBodyFields", () => {
  it("lê o modelo do guia de abertura", () => {
    const body = [
      "Bom dia!",
      "",
      "Departamento: Financeiro",
      "Responsável: Maria Souza",
      "Quando aconteceu: 26/11/2026 12:00",
      "Desde quando: hoje ao meio-dia",
      "Como está executando: Relatórios > Comissões",
      "filtro de data 01/11 a 25/11 e cliquei em Gerar",
      "",
      "Como era antes: abria em segundos",
      "Seguradora: Porto Seguro",
      "Corretor: 12345",
      "Sistema: Selletiva Smart",
      "Prioridade: Urgente",
    ].join("\n");

    expect(parseBodyFields(body)).toEqual({
      department: "Financeiro",
      responsibleName: "Maria Souza",
      occurredAt: "26/11/2026 12:00",
      since: "hoje ao meio-dia",
      stepsTaken: "Relatórios > Comissões\nfiltro de data 01/11 a 25/11 e cliquei em Gerar",
      previousBehavior: "abria em segundos",
      insurer: "Porto Seguro",
      broker: "12345",
      module: "Selletiva Smart",
      priority: "Urgente",
    });
  });

  it("ignora texto livre e rótulos desconhecidos", () => {
    expect(parseBodyFields("Olá, o relatório não abre.\nObrigado: Fulano")).toEqual({});
  });

  it("aceita marcadores e sem acento", () => {
    expect(parseBodyFields("- departamento: TI\n• responsavel = João")).toEqual({
      department: "TI",
      responsibleName: "João",
    });
  });

  it("mantém o primeiro valor quando o rótulo se repete (ex.: e-mail citado)", () => {
    expect(parseBodyFields("Departamento: Comercial\n\nDe: x\nDepartamento: Outro")).toEqual({
      department: "Comercial",
    });
  });
});

describe("parsePriority", () => {
  it("mapeia rótulos do Planner", () => {
    expect(parsePriority("Urgente")).toBe("URGENT");
    expect(parsePriority("importante")).toBe("IMPORTANT");
    expect(parsePriority("Média")).toBe("MEDIUM");
    expect(parsePriority("baixa")).toBe("LOW");
    expect(parsePriority("qualquer")).toBeNull();
  });
});

describe("parseBrazilianDateTime", () => {
  const now = new Date("2026-11-26T15:00:00Z");
  it("formatos comuns", () => {
    expect(parseBrazilianDateTime("26/11/2026 12:30", now)).toBe("2026-11-26T15:30:00.000Z");
    expect(parseBrazilianDateTime("26/11 às 12h", now)).toBe("2026-11-26T15:00:00.000Z");
    expect(parseBrazilianDateTime("2026-11-26T09:15", now)).toBe("2026-11-26T12:15:00.000Z");
    expect(parseBrazilianDateTime("ontem", now)).toBeNull();
  });
});
