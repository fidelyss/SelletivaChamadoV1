/**
 * Simula a chegada de um e-mail na caixa de chamados (sem precisar do Microsoft 365).
 *
 *   npm run email:simulate -w @selletiva/api -- --from maria@empresa.com.br --name "Maria" \
 *     --subject "[SMART] Erro ao salvar proposta" --body "Desde quando: hoje"
 */
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { prisma } from "../src/db";
import { processInboundEmail } from "../src/modules/email/inbound";

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    name: { type: "string", default: "" },
    subject: { type: "string" },
    body: { type: "string", default: "" },
  },
});

if (!values.from || values.subject === undefined) {
  console.error('Uso: --from <email> --subject "<assunto>" [--name "<nome>"] [--body "<texto>"]');
  process.exit(1);
}

const result = await processInboundEmail({
  internetMessageId: `<cli-${randomUUID()}@selletiva.local>`,
  fromEmail: values.from,
  fromName: values.name,
  subject: values.subject,
  bodyText: values.body.replace(/\\n/g, "\n"),
});
console.log(result);
await prisma.$disconnect();
