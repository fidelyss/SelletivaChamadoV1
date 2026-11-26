import { env } from "../../env";
import { getGraphAppToken } from "../../auth/entra";
import type { DirectoryProfile } from "../users/service";
import type { InboundAttachment, InboundEmail } from "./inbound";

/**
 * Cliente mínimo da Microsoft Graph (REST via fetch) para a caixa compartilhada de chamados.
 * Permissões de APLICATIVO necessárias (restritas à caixa via RBAC for Applications no Exchange):
 *   Mail.ReadWrite, Mail.Send, User.Read.All
 */
const GRAPH = "https://graph.microsoft.com/v1.0";

async function graph<T = unknown>(path: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  const token = await getGraphAppToken();
  const res = await fetch(path.startsWith("http") ? path : `${GRAPH}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: 'outlook.body-content-type="html"',
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 429 || res.status === 503) {
    if (attempt >= 4) throw new Error(`Graph ${res.status} após várias tentativas`);
    const wait = Number(res.headers.get("Retry-After") ?? 5) * 1000;
    await new Promise((r) => setTimeout(r, Math.min(wait, 60_000)));
    return graph<T>(path, init, attempt + 1);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`Graph ${init.method ?? "GET"} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  if (res.status === 202 || res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const mailbox = () => encodeURIComponent(env.MAILBOX_ADDRESS);

interface GraphRecipient {
  emailAddress: { address: string; name?: string };
}
interface GraphMessage {
  id: string;
  internetMessageId: string;
  conversationId: string;
  subject: string | null;
  from?: GraphRecipient;
  sender?: GraphRecipient;
  toRecipients?: GraphRecipient[];
  ccRecipients?: GraphRecipient[];
  body?: { contentType: string; content: string };
  uniqueBody?: { contentType: string; content: string };
  hasAttachments: boolean;
  internetMessageHeaders?: { name: string; value: string }[];
}
interface GraphAttachment {
  "@odata.type": string;
  name: string;
  contentType: string;
  size: number;
  isInline: boolean;
  contentId?: string | null;
  contentBytes?: string;
}

/** Lê as mensagens da Caixa de Entrada (as já processadas são movidas para outra pasta). */
export async function listInboxMessages(top = 20): Promise<GraphMessage[]> {
  const select = [
    "id",
    "internetMessageId",
    "conversationId",
    "subject",
    "from",
    "sender",
    "toRecipients",
    "ccRecipients",
    "body",
    "uniqueBody",
    "hasAttachments",
    "internetMessageHeaders",
  ].join(",");
  const data = await graph<{ value: GraphMessage[] }>(
    `/users/${mailbox()}/mailFolders/inbox/messages?$top=${top}&$orderby=receivedDateTime asc&$select=${select}`,
  );
  return data.value;
}

export async function getAttachments(messageId: string): Promise<InboundAttachment[]> {
  const data = await graph<{ value: GraphAttachment[] }>(`/users/${mailbox()}/messages/${messageId}/attachments`);
  return data.value
    .filter((a) => a["@odata.type"] === "#microsoft.graph.fileAttachment" && a.contentBytes)
    .map((a) => ({
      fileName: a.name,
      mimeType: a.contentType,
      content: Buffer.from(a.contentBytes!, "base64"),
      contentId: a.contentId ?? null,
      isInline: a.isInline,
    }));
}

export async function toInboundEmail(m: GraphMessage): Promise<InboundEmail> {
  const from = m.from ?? m.sender;
  return {
    internetMessageId: m.internetMessageId || `graph:${m.id}`,
    conversationId: m.conversationId,
    graphMessageId: m.id,
    fromEmail: from?.emailAddress.address ?? "",
    fromName: from?.emailAddress.name ?? null,
    toEmails: [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map((r) => r.emailAddress.address),
    subject: m.subject ?? "",
    bodyHtml: m.body?.contentType === "html" ? m.body.content : null,
    bodyText: m.body?.contentType === "text" ? m.body.content : null,
    uniqueBodyHtml: m.uniqueBody?.contentType === "html" ? m.uniqueBody.content : null,
    headers: Object.fromEntries((m.internetMessageHeaders ?? []).map((h) => [h.name, h.value])),
    attachments: m.hasAttachments ? await getAttachments(m.id) : [],
  };
}

let processedFolderId: string | null = null;

export async function ensureProcessedFolder(): Promise<string> {
  if (processedFolderId) return processedFolderId;
  const name = env.MAILBOX_PROCESSED_FOLDER.replace(/'/g, "''");
  const found = await graph<{ value: { id: string }[] }>(
    `/users/${mailbox()}/mailFolders?$filter=displayName eq '${name}'&$select=id`,
  );
  if (found.value[0]) {
    processedFolderId = found.value[0].id;
  } else {
    const created = await graph<{ id: string }>(`/users/${mailbox()}/mailFolders`, {
      method: "POST",
      body: JSON.stringify({ displayName: env.MAILBOX_PROCESSED_FOLDER }),
    });
    processedFolderId = created.id;
  }
  return processedFolderId;
}

export async function moveToProcessed(messageId: string): Promise<void> {
  const folderId = await ensureProcessedFolder();
  await graph(`/users/${mailbox()}/messages/${messageId}/move`, {
    method: "POST",
    body: JSON.stringify({ destinationId: folderId }),
  });
}

export async function markAsRead(messageId: string): Promise<void> {
  await graph(`/users/${mailbox()}/messages/${messageId}`, {
    method: "PATCH",
    body: JSON.stringify({ isRead: true }),
  });
}

/** Responde no mesmo fio do Outlook (o usuário vê a confirmação dentro da conversa original). */
export async function replyToMessage(messageId: string, to: string[], subject: string, html: string): Promise<void> {
  const draft = await graph<{ id: string }>(`/users/${mailbox()}/messages/${messageId}/createReply`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  await graph(`/users/${mailbox()}/messages/${draft.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      subject,
      body: { contentType: "HTML", content: html },
      toRecipients: to.map((address) => ({ emailAddress: { address } })),
    }),
  });
  await graph(`/users/${mailbox()}/messages/${draft.id}/send`, { method: "POST" });
}

export async function sendMail(to: string[], subject: string, html: string): Promise<void> {
  await graph(`/users/${mailbox()}/sendMail`, {
    method: "POST",
    body: JSON.stringify({
      message: {
        subject,
        body: { contentType: "HTML", content: html },
        toRecipients: to.map((address) => ({ emailAddress: { address } })),
        // pede ao Exchange do destinatário para não gerar "Resposta automática" (evita loop)
        internetMessageHeaders: [{ name: "X-Auto-Response-Suppress", value: "All" }],
      },
      saveToSentItems: true,
    }),
  });
}

/** Nome e departamento do remetente no Entra ID. */
export async function lookupDirectoryUser(email: string): Promise<DirectoryProfile | null> {
  try {
    const u = await graph<{ id: string; displayName?: string; department?: string; jobTitle?: string; mail?: string }>(
      `/users/${encodeURIComponent(email)}?$select=id,displayName,department,jobTitle,mail`,
    );
    return { email, name: u.displayName, department: u.department, jobTitle: u.jobTitle, entraOid: u.id };
  } catch (err) {
    if ((err as { status?: number }).status === 404) return null;
    throw err;
  }
}
