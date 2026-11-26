import type { FastifyInstance } from "fastify";
import { DEFAULT_EVIDENCE_CONFIG, normalizeTag } from "@selletiva/shared";
import { prisma } from "../src/db";
import { invalidateRouting } from "../src/modules/queues/aliasIndex";

export const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ticket_events, ticket_comments, attachments, email_messages, tickets, sessions,
       categories, queue_aliases, queues, users, departments, sla_policies, holidays, app_settings
     RESTART IDENTITY CASCADE`,
  );
  invalidateRouting();

  const financeiro = await prisma.department.create({ data: { name: "Financeiro" } });
  const ti = await prisma.department.create({ data: { name: "TI" } });

  const agent = await prisma.user.create({
    data: { email: "agente@selletiva.local", name: "Agente TI", role: "AGENT", departmentId: ti.id },
  });
  const admin = await prisma.user.create({
    data: { email: "admin@selletiva.local", name: "Admin TI", role: "ADMIN", departmentId: ti.id },
  });
  const requester = await prisma.user.create({
    data: { email: "maria@selletiva.local", name: "Maria Souza", departmentId: financeiro.id },
  });
  const other = await prisma.user.create({
    data: { email: "joao@selletiva.local", name: "João Lima", departmentId: financeiro.id },
  });

  const mkQueue = async (
    key: string,
    name: string,
    aliases: string[],
    extra: { isDefault?: boolean; defaultAssigneeId?: string; evidenceConfig?: object } = {},
  ) => {
    const q = await prisma.queue.create({
      data: {
        key,
        name,
        isDefault: extra.isDefault ?? false,
        defaultAssigneeId: extra.defaultAssigneeId,
        evidenceConfig: extra.evidenceConfig ?? DEFAULT_EVIDENCE_CONFIG,
      },
    });
    const unique = new Map([key, ...aliases].map((alias) => [normalizeTag(alias), alias]));
    for (const [normalized, alias] of unique) {
      await prisma.queueAlias.create({ data: { queueId: q.id, alias, normalized } });
    }
    return q;
  };

  const smart = await mkQueue("SMART", "Sistema (Selletiva Smart)", ["SISTEMA"], { defaultAssigneeId: agent.id });
  const relatorio = await mkQueue("RELATORIO", "Relatórios", ["Relatório"]);
  const automacao = await mkQueue("AUTOMACAO", "Automações", ["Automação", "RPA"]);
  const triagem = await mkQueue("TRIAGEM", "Triagem", [], {
    isDefault: true,
    evidenceConfig: { ...DEFAULT_EVIDENCE_CONFIG, since: "optional", stepsTaken: "optional" },
  });
  const category = await prisma.category.create({ data: { queueId: relatorio.id, name: "Não carrega" } });

  return {
    departments: { financeiro, ti },
    users: { agent, admin, requester, other },
    queues: { smart, relatorio, automacao, triagem },
    category,
  };
}

export type Fixture = Awaited<ReturnType<typeof resetDb>>;

export async function loginAs(app: FastifyInstance, userId: string): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/api/auth/dev-login", payload: { userId } });
  if (res.statusCode !== 200) throw new Error(`login falhou: ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === "sc_session");
  if (!cookie) throw new Error("cookie de sessão ausente");
  return `sc_session=${cookie.value}`;
}

export function multipartBody(files: { name: string; type: string; content: Buffer }[]) {
  const boundary = `----selletiva${Date.now()}`;
  const chunks: Buffer[] = [];
  for (const f of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f.name}"\r\nContent-Type: ${f.type}\r\n\r\n`,
      ),
      f.content,
      Buffer.from("\r\n"),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}
