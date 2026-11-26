/**
 * Normaliza um texto para comparação de tags/aliases:
 * remove acentos, converte para maiúsculas e descarta tudo que não for letra ou número.
 *
 *   normalizeTag("Relatório")   -> "RELATORIO"
 *   normalizeTag(" automação ") -> "AUTOMACAO"
 *   normalizeTag("Selletiva Smart") -> "SELLETIVASMART"
 */
export function normalizeTag(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Colapsa espaços repetidos e apara as pontas. */
export function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}
