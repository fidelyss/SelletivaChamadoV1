import { formatProtocol, PRIORITY_LABELS, STATUS_LABELS, type Priority, type TicketStatus } from "@selletiva/shared";
import { env } from "../../env";
import { escapeHtml } from "../../lib/html";

/**
 * Templates HTML dos e-mails (compatíveis com Outlook: tabelas + estilos inline).
 * As cores seguem os tokens da marca definidos no frontend (apps/web/src/styles/theme.css).
 */
const BRAND = {
  primary: "#0B3B6F",
  accent: "#F5A800",
  text: "#1F2937",
  muted: "#6B7280",
  bg: "#F3F5F8",
};

interface TicketInfo {
  id: string;
  number: number;
  title: string;
  status: TicketStatus;
  priority: Priority;
  queueName: string;
}

export const ticketUrl = (id: string) => `${env.APP_URL}/chamados/${id}`;

function layout(opts: { preheader: string; heading: string; bodyHtml: string; ticket: TicketInfo; cta?: { label: string; url: string } }) {
  const t = opts.ticket;
  const cta = opts.cta ?? { label: "Acompanhar chamado", url: ticketUrl(t.id) };
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escapeHtml(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.bg};font-family:Segoe UI,Arial,sans-serif;color:${BRAND.text}">
<span style="display:none;max-height:0;overflow:hidden">${escapeHtml(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};padding:24px 0">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden">
  <tr><td style="background:${BRAND.primary};padding:20px 28px;color:#ffffff;font-size:18px;font-weight:600">
    Selletiva <span style="color:${BRAND.accent}">Chamados</span> <span style="font-weight:400;font-size:14px;opacity:.85">· TI</span>
  </td></tr>
  <tr><td style="padding:28px">
    <p style="margin:0 0 6px;font-size:13px;color:${BRAND.muted}">${formatProtocol(t.number)} · ${escapeHtml(t.queueName)}</p>
    <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escapeHtml(opts.heading)}</h1>
    ${opts.bodyHtml}
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:4px 16px 4px 0;color:${BRAND.muted}">Assunto</td><td style="padding:4px 0"><strong>${escapeHtml(t.title)}</strong></td></tr>
      <tr><td style="padding:4px 16px 4px 0;color:${BRAND.muted}">Status</td><td style="padding:4px 0">${STATUS_LABELS[t.status]}</td></tr>
      <tr><td style="padding:4px 16px 4px 0;color:${BRAND.muted}">Prioridade</td><td style="padding:4px 0">${PRIORITY_LABELS[t.priority]}</td></tr>
    </table>
    <a href="${cta.url}" style="display:inline-block;background:${BRAND.primary};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:600">${escapeHtml(cta.label)}</a>
  </td></tr>
  <tr><td style="padding:16px 28px;background:#FAFBFC;font-size:12px;color:${BRAND.muted};border-top:1px solid #E5E7EB">
    Responda este e-mail para adicionar informações ao chamado (mantenha <strong>[#${formatProtocol(t.number)}]</strong> no assunto).<br>
    Equipe de TI · Selletiva
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const p = (text: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${text}</p>`;
const quote = (text: string) =>
  `<div style="margin:12px 0;padding:12px 16px;background:${BRAND.bg};border-left:4px solid ${BRAND.accent};font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(text)}</div>`;

export function ticketCreatedEmail(t: TicketInfo, opts: { requesterName: string; missingInfo: boolean; viaEmail: boolean }) {
  const parts = [
    p(`Olá, ${escapeHtml(opts.requesterName.split(" ")[0] ?? "")}! Recebemos seu chamado e ele já está na fila <strong>${escapeHtml(t.queueName)}</strong> da TI.`),
  ];
  if (opts.missingInfo) {
    parts.push(
      p(
        `<strong>Faltam algumas informações</strong> para começarmos o atendimento (departamento, desde quando acontece, como você está executando…). Quanto mais evidências, mais rápido resolvemos.`,
      ),
    );
  }
  parts.push(p("Você receberá um e-mail a cada atualização importante."));
  return {
    subject: `[#${formatProtocol(t.number)}] Recebemos seu chamado: ${t.title}`,
    html: layout({
      preheader: `Protocolo ${formatProtocol(t.number)}`,
      heading: "Chamado aberto com sucesso",
      bodyHtml: parts.join(""),
      ticket: t,
      cta: opts.missingInfo
        ? { label: "Completar informações", url: `${ticketUrl(t.id)}?completar=1` }
        : undefined,
    }),
  };
}

export function staffNewTicketEmail(t: TicketInfo, opts: { requesterName: string; description: string }) {
  return {
    subject: `[#${formatProtocol(t.number)}] Novo chamado em ${t.queueName}: ${t.title}`,
    html: layout({
      preheader: `Novo chamado de ${opts.requesterName}`,
      heading: "Novo chamado na sua fila",
      bodyHtml: p(`Aberto por <strong>${escapeHtml(opts.requesterName)}</strong>.`) + quote(opts.description.slice(0, 1500)),
      ticket: t,
      cta: { label: "Abrir no painel", url: ticketUrl(t.id) },
    }),
  };
}

export function statusChangedEmail(t: TicketInfo, opts: { from: TicketStatus; actorName: string; note?: string }) {
  const messages: Partial<Record<TicketStatus, string>> = {
    IN_PROGRESS: `Seu chamado está <strong>em atendimento</strong> com ${escapeHtml(opts.actorName)}.`,
    WAITING_USER: `Precisamos de uma <strong>resposta sua</strong> para continuar. Responda este e-mail ou acesse o chamado.`,
    WAITING_THIRD_PARTY: `Seu chamado está <strong>aguardando um terceiro</strong> (fornecedor/seguradora). Avisaremos assim que houver retorno.`,
    RESOLVED: `Seu chamado foi <strong>resolvido</strong>. Se ainda houver problema, basta responder este e-mail que ele será reaberto. Conte como foi o atendimento!`,
    CLOSED: `Seu chamado foi <strong>encerrado</strong>.`,
    CANCELED: `Seu chamado foi <strong>cancelado</strong>.`,
  };
  const body = (messages[t.status] ? p(messages[t.status]!) : p(`Status alterado para <strong>${STATUS_LABELS[t.status]}</strong>.`)) +
    (opts.note ? quote(opts.note) : "");
  return {
    subject: `[#${formatProtocol(t.number)}] ${STATUS_LABELS[t.status]}: ${t.title}`,
    html: layout({
      preheader: `Status: ${STATUS_LABELS[t.status]}`,
      heading: STATUS_LABELS[t.status],
      bodyHtml: body,
      ticket: t,
      cta: t.status === "RESOLVED" ? { label: "Avaliar atendimento", url: `${ticketUrl(t.id)}?avaliar=1` } : undefined,
    }),
  };
}

export function newCommentEmail(t: TicketInfo, opts: { authorName: string; body: string; toStaff: boolean }) {
  return {
    subject: `[#${formatProtocol(t.number)}] Nova mensagem: ${t.title}`,
    html: layout({
      preheader: `${opts.authorName} respondeu`,
      heading: opts.toStaff ? "O solicitante respondeu" : "Nova resposta da TI",
      bodyHtml: p(`<strong>${escapeHtml(opts.authorName)}</strong> escreveu:`) + quote(opts.body.slice(0, 4000)),
      ticket: t,
    }),
  };
}

export function assignedEmail(t: TicketInfo, opts: { assigneeName: string; actorName: string }) {
  return {
    subject: `[#${formatProtocol(t.number)}] Atribuído a você: ${t.title}`,
    html: layout({
      preheader: `Atribuído por ${opts.actorName}`,
      heading: "Chamado atribuído a você",
      bodyHtml: p(`${escapeHtml(opts.actorName)} atribuiu este chamado a <strong>${escapeHtml(opts.assigneeName)}</strong>.`),
      ticket: t,
      cta: { label: "Abrir no painel", url: ticketUrl(t.id) },
    }),
  };
}
