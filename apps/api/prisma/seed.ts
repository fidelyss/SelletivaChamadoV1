/**
 * Dados iniciais.
 *  - Sempre: filas (abas) com tags, categorias, departamentos, SLA e feriados nacionais.
 *  - Só em desenvolvimento: usuários de exemplo e alguns chamados simulados por e-mail.
 * Pode ser executado mais de uma vez (idempotente para os cadastros básicos).
 */
import { randomBytes } from "node:crypto";
import { DEFAULT_EVIDENCE_CONFIG, DEFAULT_SLA, normalizeTag, PRIORITIES } from "@selletiva/shared";
import { prisma } from "../src/db";
import { env } from "../src/env";
import { hashPassword } from "../src/lib/password";

const QUEUES = [
  {
    key: "SMART",
    name: "Sistema (Selletiva Smart)",
    description: "Erros, telas, acessos e melhorias no sistema Selletiva Smart.",
    color: "#0B3B6F",
    icon: "monitor",
    sortOrder: 10,
    aliases: ["SMART", "SISTEMA", "SISTEMAS", "Selletiva Smart"],
    categories: ["Erro / tela", "Acesso / login", "Cadastro", "Cotação / proposta", "Melhoria"],
    evidence: { ...DEFAULT_EVIDENCE_CONFIG, occurredAt: "required" as const },
  },
  {
    key: "RELATORIO",
    name: "Relatórios",
    description: "Relatórios que não carregam, dados faltando, novos campos ou novos relatórios.",
    color: "#1C7C54",
    icon: "bar-chart",
    sortOrder: 20,
    aliases: ["RELATORIO", "Relatório", "RELATORIOS", "Relatórios", "REPORT", "BI"],
    categories: ["Não carrega", "Dados faltando / incorretos", "Novo campo / coluna", "Novo relatório"],
    evidence: { ...DEFAULT_EVIDENCE_CONFIG, module: "required" as const },
  },
  {
    key: "AUTOMACAO",
    name: "Automações",
    description: "Robôs, integrações e rotinas automáticas.",
    color: "#7A3E9D",
    icon: "bot",
    sortOrder: 30,
    aliases: ["AUTOMACAO", "Automação", "AUTOMACOES", "Automações", "ROBO", "Robô", "RPA"],
    categories: ["Robô parado", "Erro na execução", "Nova automação"],
    evidence: { ...DEFAULT_EVIDENCE_CONFIG, occurredAt: "required" as const },
  },
  {
    key: "TRIAGEM",
    name: "Triagem",
    description: "Chamados sem tag reconhecida. A TI classifica e move para a fila certa.",
    color: "#6B7280",
    icon: "inbox",
    sortOrder: 90,
    isDefault: true,
    aliases: [],
    categories: [],
    evidence: { ...DEFAULT_EVIDENCE_CONFIG, since: "optional" as const, stepsTaken: "optional" as const },
  },
];

// Exemplos — ajuste no Admin conforme o organograma real
const DEPARTMENTS = ["Comercial", "Financeiro", "Operações", "Sinistros", "Cadastro", "RH", "Diretoria", "Marketing", "TI"];

// Feriados nacionais (confira e acrescente os municipais/estaduais no Admin)
const HOLIDAYS: [string, string][] = [
  ["2026-12-25", "Natal"],
  ["2027-01-01", "Confraternização Universal"],
  ["2027-02-08", "Carnaval"],
  ["2027-02-09", "Carnaval"],
  ["2027-03-26", "Sexta-feira Santa"],
  ["2027-04-21", "Tiradentes"],
  ["2027-05-01", "Dia do Trabalho"],
  ["2027-05-27", "Corpus Christi"],
  ["2027-09-07", "Independência"],
  ["2027-10-12", "Nossa Senhora Aparecida"],
  ["2027-11-02", "Finados"],
  ["2027-11-15", "Proclamação da República"],
  ["2027-11-20", "Consciência Negra"],
  ["2027-12-25", "Natal"],
];

async function seedCatalog() {
  for (const name of DEPARTMENTS) {
    await prisma.department.upsert({ where: { name }, create: { name }, update: {} });
  }

  for (const q of QUEUES) {
    const queue = await prisma.queue.upsert({
      where: { key: q.key },
      create: {
        key: q.key,
        name: q.name,
        description: q.description,
        color: q.color,
        icon: q.icon,
        sortOrder: q.sortOrder,
        isDefault: q.isDefault ?? false,
        evidenceConfig: q.evidence,
      },
      update: {},
    });
    for (const alias of q.aliases) {
      const normalized = normalizeTag(alias);
      await prisma.queueAlias.upsert({
        where: { normalized },
        create: { queueId: queue.id, alias, normalized },
        update: {},
      });
    }
    for (const name of q.categories) {
      await prisma.category.upsert({
        where: { queueId_name: { queueId: queue.id, name } },
        create: { queueId: queue.id, name },
        update: {},
      });
    }
  }

  for (const priority of PRIORITIES) {
    await prisma.slaPolicy.upsert({ where: { priority }, create: { priority, ...DEFAULT_SLA[priority] }, update: {} });
  }
  for (const [date, name] of HOLIDAYS) {
    await prisma.holiday.upsert({ where: { date }, create: { date, name }, update: {} });
  }
}

async function seedBreakGlassAdmin() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@selletiva.local").toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing?.passwordHash) return;
  const password = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString("base64url");
  const ti = await prisma.department.findUnique({ where: { name: "TI" } });
  await prisma.user.upsert({
    where: { email },
    create: {
      email,
      name: "Administrador (emergência)",
      role: "ADMIN",
      departmentId: ti?.id,
      passwordHash: await hashPassword(password),
    },
    update: { role: "ADMIN", passwordHash: await hashPassword(password) },
  });
  console.log(`\n  Admin de emergência: ${email}`);
  if (!process.env.SEED_ADMIN_PASSWORD) console.log(`  Senha gerada (anote agora, não será exibida de novo): ${password}\n`);
}

async function seedDevData() {
  const deps = Object.fromEntries((await prisma.department.findMany()).map((d) => [d.name, d.id]));
  const users = [
    { email: "gestor.ti@selletiva.local", name: "Gestor de TI", role: "MANAGER" as const, dep: "TI" },
    { email: "sistemas@selletiva.local", name: "Analista de Sistemas", role: "AGENT" as const, dep: "TI" },
    { email: "bi@selletiva.local", name: "Analista de BI", role: "AGENT" as const, dep: "TI" },
    { email: "financeiro@selletiva.local", name: "Usuária do Financeiro", role: "REQUESTER" as const, dep: "Financeiro" },
    { email: "comercial@selletiva.local", name: "Usuário do Comercial", role: "REQUESTER" as const, dep: "Comercial" },
  ];
  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      create: { email: u.email, name: u.name, role: u.role, departmentId: deps[u.dep] },
      update: {},
    });
  }

  const sistemas = await prisma.user.findUniqueOrThrow({ where: { email: "sistemas@selletiva.local" } });
  const bi = await prisma.user.findUniqueOrThrow({ where: { email: "bi@selletiva.local" } });
  await prisma.queue.update({ where: { key: "SMART" }, data: { defaultAssigneeId: sistemas.id } });
  await prisma.queue.update({ where: { key: "RELATORIO" }, data: { defaultAssigneeId: bi.id } });

  if ((await prisma.ticket.count()) > 0) return;

  // Chamados de exemplo entrando pelo mesmo caminho dos e-mails reais
  const { processInboundEmail } = await import("../src/modules/email/inbound");
  const samples = [
    {
      fromEmail: "financeiro@selletiva.local",
      fromName: "Usuária do Financeiro",
      subject: "[RELATORIO] Relatório de comissões não carrega",
      body: "Bom dia!\n\nO relatório de comissões fica carregando e não abre.\n\nDesde quando: hoje ao meio-dia\nComo está executando: Relatórios > Comissões > filtro 01/11 a 25/11 > Gerar\nComo era antes: abria em poucos segundos\nSistema: Selletiva Smart > Relatórios > Comissões",
    },
    {
      fromEmail: "comercial@selletiva.local",
      fromName: "Usuário do Comercial",
      subject: "[smart] erro ao salvar proposta",
      body: "Ao salvar a proposta aparece 'erro inesperado'.\nSeguradora: Porto Seguro",
    },
    {
      fromEmail: "comercial@selletiva.local",
      fromName: "Usuário do Comercial",
      subject: "RE: \"AUTOMAÇÃO\" robô de boletos parado",
      body: "O robô que baixa os boletos não rodou hoje.\nQuando aconteceu: 26/11/2026 08:00\nDesde quando: hoje cedo\nComo está executando: nada, ele roda sozinho\nComo era antes: às 8h os boletos já estavam na pasta",
    },
    {
      fromEmail: "financeiro@selletiva.local",
      fromName: "Usuária do Financeiro",
      subject: "Dúvida sobre acesso",
      body: "Preciso de acesso ao módulo de conciliação.",
    },
  ];
  for (const s of samples) {
    const r = await processInboundEmail({
      internetMessageId: `<seed-${randomBytes(6).toString("hex")}@selletiva.local>`,
      fromEmail: s.fromEmail,
      fromName: s.fromName,
      subject: s.subject,
      bodyText: s.body,
    });
    console.log(`  e-mail "${s.subject}" -> ${r.outcome} ${r.queueKey ?? ""}`);
  }
}

await seedCatalog();
await seedBreakGlassAdmin();
if (!env.isProd) await seedDevData();
console.log("Seed concluído.");
await prisma.$disconnect();
