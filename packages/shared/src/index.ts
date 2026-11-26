import { z } from "zod";

// Mensagens de validação do Zod em português (front e back usam a mesma instância)
z.config(z.locales.pt());

export * from "./bodyFields";
export * from "./constants";
export * from "./schemas";
export * from "./sla";
export * from "./subjectTag";
export * from "./text";
