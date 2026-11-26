import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Inbox, Mail, RefreshCw, Send } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { formatProtocol } from "@selletiva/shared";
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Modal, PageLoader, Tabs, Textarea } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { invalidateTickets, useMeta } from "@/lib/queries";
import type { EmailLogItem, InboundResult } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";

const TEMPLATE = `Bom dia!

Descreva aqui o que está acontecendo.

Departamento: Financeiro
Responsável: Maria Souza
Quando aconteceu: 26/11/2026 12:00
Desde quando: hoje ao meio-dia
Como está executando: Relatórios > Comissões > filtro de novembro > Gerar
Como era antes: abria em poucos segundos
Sistema: Selletiva Smart > Relatórios
Seguradora:
Corretor:`;

const OUTCOME_LABEL: Record<string, string> = {
  created: "Chamado criado",
  commented: "Comentário adicionado",
  processing: "Processando",
  "created-with-errors": "Criado (com erros)",
};

function outcomeBadge(m: EmailLogItem) {
  if (m.direction === "OUTBOUND") {
    const tone = { SENT: "success", SIMULATED: "info", PENDING: "neutral", FAILED: "danger" } as const;
    const label = { SENT: "Enviado", SIMULATED: "Simulado", PENDING: "Na fila", FAILED: "Falhou" } as const;
    return m.status ? <Badge tone={tone[m.status]}>{label[m.status]}</Badge> : null;
  }
  if (!m.outcome) return null;
  if (m.outcome.startsWith("ignored:")) return <Badge tone="warning">Ignorado ({m.outcome.slice(8)})</Badge>;
  return <Badge tone={m.outcome === "created" ? "success" : "primary"}>{OUTCOME_LABEL[m.outcome] ?? m.outcome}</Badge>;
}

function Simulator() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [form, setForm] = useState({ fromEmail: user?.email ?? "", fromName: user?.name ?? "", subject: "[SMART] ", body: "" });
  const [result, setResult] = useState<InboundResult | null>(null);
  const sim = useMutation({
    mutationFn: () => api<InboundResult>("/api/admin/email/simulate", { body: form }),
    onSuccess: (r) => {
      setResult(r);
      invalidateTickets(client);
      void client.invalidateQueries({ queryKey: ["email-log"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Card>
      <CardHeader
        title="Simular e-mail recebido"
        description="Passa pelo mesmo caminho de um e-mail real: tag no assunto, leitura dos campos do corpo e resposta automática."
      />
      <form
        className="grid gap-3 p-5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          sim.mutate();
        }}
      >
        <Field label="Remetente (e-mail)" required htmlFor="sim-from">
          <Input id="sim-from" type="email" value={form.fromEmail} onChange={set("fromEmail")} required />
        </Field>
        <Field label="Nome do remetente" htmlFor="sim-name">
          <Input id="sim-name" value={form.fromName} onChange={set("fromName")} />
        </Field>
        <Field label="Assunto" required className="sm:col-span-2" hint="Experimente: [SMART], [relatório], “Automação”, RE: [#CH-000001]…" htmlFor="sim-subject">
          <Input id="sim-subject" value={form.subject} onChange={set("subject")} className="font-mono" />
        </Field>
        <Field label="Corpo" className="sm:col-span-2" htmlFor="sim-body">
          <Textarea id="sim-body" rows={7} value={form.body} onChange={set("body")} />
        </Field>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button type="submit" loading={sim.isPending}>
            <Send className="size-4" /> Simular chegada
          </Button>
          <Button variant="ghost" onClick={() => setForm((f) => ({ ...f, body: TEMPLATE }))}>
            Usar modelo do guia
          </Button>
        </div>
        {result && (
          <div className="rounded-md border border-border bg-surface-2 px-3 py-2.5 text-[13px] sm:col-span-2" role="status">
            {result.outcome === "created" && (
              <p>
                ✅ Chamado <strong>{result.ticketNumber ? formatProtocol(result.ticketNumber) : ""}</strong> criado na fila <strong>{result.queueKey}</strong>.{" "}
                <Link to={`/chamados/${result.ticketId}`} className="font-medium text-primary underline">
                  Abrir
                </Link>
              </p>
            )}
            {result.outcome === "commented" && (
              <p>
                💬 Adicionado como resposta ao chamado {result.ticketNumber ? formatProtocol(result.ticketNumber) : ""}.{" "}
                <Link to={`/chamados/${result.ticketId}`} className="font-medium text-primary underline">
                  Abrir
                </Link>
              </p>
            )}
            {result.outcome === "ignored" && <p>⚠️ E-mail ignorado: {result.reason}</p>}
            {result.outcome === "duplicate" && <p>E-mail duplicado (já processado).</p>}
          </div>
        )}
      </form>
    </Card>
  );
}

function EmailLog() {
  const [direction, setDirection] = useState<"" | "INBOUND" | "OUTBOUND">("");
  const [preview, setPreview] = useState<EmailLogItem | null>(null);
  const log = useQuery({
    queryKey: ["email-log", direction],
    queryFn: () => api<EmailLogItem[]>("/api/admin/email/log", { query: { direction } }),
    refetchInterval: 15_000,
  });

  return (
    <Card>
      <CardHeader
        title="Registro de e-mails"
        description="Últimos 100 — recebidos pela caixa de chamados e notificações enviadas"
        actions={
          <Button variant="outline" size="icon" onClick={() => void log.refetch()} aria-label="Atualizar">
            <RefreshCw className={log.isFetching ? "size-4 animate-spin" : "size-4"} />
          </Button>
        }
      />
      <div className="px-3">
        <Tabs
          value={direction || "all"}
          onChange={(v) => setDirection(v === "all" ? "" : (v as "INBOUND" | "OUTBOUND"))}
          items={[
            { id: "all", label: "Todos" },
            { id: "INBOUND", label: "Recebidos", icon: <Inbox className="size-3.5" /> },
            { id: "OUTBOUND", label: "Enviados", icon: <Send className="size-3.5" /> },
          ]}
        />
      </div>
      {log.isLoading ? (
        <PageLoader />
      ) : log.error ? (
        <div className="p-4">
          <ErrorState error={log.error} />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-border bg-surface-2 text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Quando</th>
                <th className="px-3 py-2.5 font-medium">De / Para</th>
                <th className="px-3 py-2.5 font-medium">Assunto</th>
                <th className="px-3 py-2.5 font-medium">Resultado</th>
                <th className="px-4 py-2.5 font-medium">Chamado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {log.data?.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-2 text-xs whitespace-nowrap text-muted">{formatDateTime(m.createdAt)}</td>
                  <td className="max-w-56 px-3 py-2">
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      {m.direction === "INBOUND" ? <Inbox className="size-3" /> : <Mail className="size-3" />}
                      {m.direction === "INBOUND" ? "de" : "para"}
                    </span>
                    <p className="truncate">{m.direction === "INBOUND" ? m.fromEmail : m.toEmails.join(", ")}</p>
                  </td>
                  <td className="max-w-80 px-3 py-2">
                    <p className="truncate font-mono text-xs" title={m.subject}>
                      {m.subject}
                    </p>
                    {m.error && <p className="truncate text-xs text-danger" title={m.error}>{m.error}</p>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      {outcomeBadge(m)}
                      {m.direction === "OUTBOUND" && (
                        <button type="button" onClick={() => setPreview(m)} className="text-subtle hover:text-primary" aria-label="Pré-visualizar e-mail">
                          <Eye className="size-4" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    {m.ticket ? (
                      <Link to={`/chamados/${m.ticket.id}`} className="font-mono text-xs font-semibold text-primary hover:underline">
                        {formatProtocol(m.ticket.number)}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.subject ?? ""} description={preview ? `Para: ${preview.toEmails.join(", ")}` : undefined} size="lg">
        {preview && (
          <iframe
            title="Pré-visualização do e-mail"
            src={`/api/admin/email/${preview.id}/preview`}
            sandbox=""
            className="h-[60vh] w-full rounded-md border border-border bg-white"
          />
        )}
      </Modal>
    </Card>
  );
}

export function EmailAdmin() {
  const meta = useMeta();
  return (
    <div className="space-y-5">
      <div
        className={
          meta.data?.mailboxConfigured
            ? "rounded-lg border border-success/30 bg-success-soft px-4 py-3 text-sm text-success"
            : "rounded-lg border border-info/30 bg-info-soft px-4 py-3 text-sm text-info"
        }
      >
        {meta.data?.mailboxConfigured ? (
          <>
            Caixa de chamados conectada: <strong>{meta.data.mailboxAddress}</strong>. Os e-mails são lidos automaticamente pelo worker.
          </>
        ) : (
          <>
            <strong>Modo simulado:</strong> a caixa de e-mail (Microsoft 365) ainda não foi configurada. Use o simulador abaixo; as
            notificações ficam registradas como “Simulado” em vez de serem enviadas.
          </>
        )}
      </div>
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Simulator />
        <EmailLog />
      </div>
    </div>
  );
}
