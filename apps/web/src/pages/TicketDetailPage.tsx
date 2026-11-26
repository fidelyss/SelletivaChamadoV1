import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bot,
  CalendarClock,
  Lock,
  Mail,
  Send,
  Sparkles,
  Star,
  TriangleExclamationPoint,
  UserRoundCheck,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  CHANNEL_LABELS,
  EVIDENCE_FIELDS,
  PRIORITIES,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TICKET_STATUSES,
  type EvidenceKey,
  type TicketStatus,
} from "@selletiva/shared";
import { AttachmentGallery, AttachmentUploader } from "@/components/Attachments";
import { HtmlFrame } from "@/components/HtmlFrame";
import { ChannelBadge, PriorityBadge, QueueBadge, SlaChip, StatusBadge } from "@/components/TicketBadges";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorState,
  Field,
  Input,
  Modal,
  PageLoader,
  Select,
  Switch,
  Textarea,
} from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { invalidateTickets, useDepartments, useQueues, useStaff, useTicket, useUpdateTicket } from "@/lib/queries";
import type { TicketComment, TicketDetail, TicketEvent, UploadedFile } from "@/lib/types";
import { cn, formatDateTime, fromNow, isoToLocalInput, localInputToIso } from "@/lib/utils";

/* ----------------------------- Timeline ------------------------------ */

const STATUS_OR_RAW = (v: string | null) => (v && v in STATUS_LABELS ? STATUS_LABELS[v as TicketStatus] : v ?? "—");
const PRIORITY_OR_RAW = (v: string | null) =>
  v && v in PRIORITY_LABELS ? PRIORITY_LABELS[v as keyof typeof PRIORITY_LABELS] : v ?? "—";

function describeEvent(e: TicketEvent): ReactNode | null {
  const b = (s: ReactNode) => <strong className="font-medium text-fg">{s}</strong>;
  switch (e.type) {
    case "CREATED":
      return <>abriu o chamado na fila {b(e.toValue)}</>;
    case "STATUS_CHANGED":
      return <>alterou o status de {b(STATUS_OR_RAW(e.fromValue))} para {b(STATUS_OR_RAW(e.toValue))}</>;
    case "PRIORITY_CHANGED":
      return <>alterou a prioridade de {b(PRIORITY_OR_RAW(e.fromValue))} para {b(PRIORITY_OR_RAW(e.toValue))}</>;
    case "QUEUE_CHANGED":
      return <>moveu da fila {b(e.fromValue)} para {b(e.toValue)}</>;
    case "CATEGORY_CHANGED":
      return e.toValue ? <>definiu a categoria {b(e.toValue)}</> : <>removeu a categoria</>;
    case "ASSIGNED":
      return e.toValue ? <>atribuiu a {b(e.toValue)}</> : <>removeu o responsável</>;
    case "TITLE_CHANGED":
      return <>alterou o assunto para {b(e.toValue)}</>;
    case "DUE_CHANGED":
      return e.toValue ? <>definiu o prazo para {b(formatDateTime(e.toValue))}</> : <>removeu o prazo</>;
    case "INFO_COMPLETED":
      return <>completou as informações do chamado</>;
    case "SATISFACTION_RATED":
      return <>avaliou o atendimento com {b(`${e.toValue} estrela(s)`)}</>;
    default:
      return null; // comentários aparecem como mensagens
  }
}

function CommentItem({ c }: { c: TicketComment }) {
  const [formatted, setFormatted] = useState(false);
  const isTeam = c.author && c.author.role !== "REQUESTER";
  return (
    <li className="flex gap-3">
      <Avatar name={c.author?.name ?? "?"} className={cn("mt-0.5", isTeam && "bg-primary text-primary-fg")} />
      <div
        className={cn(
          "min-w-0 flex-1 rounded-lg border px-4 py-3",
          c.internal ? "border-note-border bg-note" : "border-border bg-surface",
        )}
      >
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="text-[13px] font-medium text-fg">{c.author?.name ?? "Sistema"}</span>
          {isTeam && <Badge tone="primary">TI</Badge>}
          {c.internal && (
            <Badge tone="warning">
              <Lock className="size-3" /> Nota interna — só a TI vê
            </Badge>
          )}
          {c.channel === "EMAIL" && (
            <span className="inline-flex items-center gap-1">
              <Mail className="size-3" /> via e-mail
            </span>
          )}
          <span title={formatDateTime(c.createdAt)}>· {fromNow(c.createdAt)}</span>
        </div>
        {formatted && c.bodyHtml ? (
          <HtmlFrame html={c.bodyHtml} title="Mensagem formatada" />
        ) : (
          <p className="prose-ticket text-[14px]">{c.body}</p>
        )}
        {c.bodyHtml && (
          <button type="button" onClick={() => setFormatted((f) => !f)} className="mt-1 text-xs text-primary hover:underline">
            {formatted ? "Ver texto simples" : "Ver e-mail formatado"}
          </button>
        )}
        {c.attachments.length > 0 && <AttachmentGallery items={c.attachments} className="mt-3" />}
      </div>
    </li>
  );
}

/* ------------------------- Completar informações ------------------------- */

function CompleteInfoModal({ ticket, open, onClose }: { ticket: TicketDetail; open: boolean; onClose: () => void }) {
  const departments = useDepartments();
  const client = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setValues({
      departmentId: ticket.department?.id ?? "",
      responsibleName: ticket.responsibleName ?? "",
      occurredAt: isoToLocalInput(ticket.evidence.occurredAt),
      since: ticket.evidence.since ?? "",
      stepsTaken: ticket.evidence.stepsTaken ?? "",
      previousBehavior: ticket.evidence.previousBehavior ?? "",
      module: ticket.evidence.module ?? "",
      insurer: ticket.evidence.insurer ?? "",
      broker: ticket.evidence.broker ?? "",
    });
  }, [open, ticket]);

  const save = useMutation({
    mutationFn: () =>
      api<{ missing: string[] }>(`/api/tickets/${ticket.id}/complete`, {
        body: {
          departmentId: values.departmentId || null,
          responsibleName: values.responsibleName || null,
          occurredAt: localInputToIso(values.occurredAt ?? ""),
          since: values.since || null,
          stepsTaken: values.stepsTaken || null,
          previousBehavior: values.previousBehavior || null,
          module: values.module || null,
          insurer: values.insurer || null,
          broker: values.broker || null,
        },
      }),
    onSuccess: (res) => {
      invalidateTickets(client, ticket.id);
      if (res.missing.length) toast.warning("Salvo, mas ainda faltam campos obrigatórios.");
      else {
        toast.success("Informações completas. Obrigado!");
        onClose();
      }
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const cfg = ticket.queue.evidenceConfig;
  const set = (k: string) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Completar informações do chamado"
      description="Com estas respostas a TI consegue começar o atendimento sem precisar te procurar."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending}>
            Salvar informações
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Departamento" required htmlFor="c-dep">
          <Select id="c-dep" value={values.departmentId ?? ""} onChange={set("departmentId")}>
            <option value="">Selecione…</option>
            {departments.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Nome do responsável" required htmlFor="c-resp">
          <Input id="c-resp" value={values.responsibleName ?? ""} onChange={set("responsibleName")} />
        </Field>
        {EVIDENCE_FIELDS.filter((f) => cfg[f.key] !== "hidden").map((f) => (
          <Field
            key={f.key}
            label={f.label}
            required={cfg[f.key] === "required"}
            hint={f.help}
            htmlFor={`c-${f.key}`}
            className={cn(f.type === "textarea" && "sm:col-span-2")}
          >
            {f.type === "datetime" ? (
              <Input id={`c-${f.key}`} type="datetime-local" value={values[f.key] ?? ""} onChange={set(f.key)} />
            ) : f.type === "textarea" ? (
              <Textarea id={`c-${f.key}`} rows={3} placeholder={f.placeholder} value={values[f.key] ?? ""} onChange={set(f.key)} />
            ) : (
              <Input id={`c-${f.key}`} placeholder={f.placeholder} value={values[f.key] ?? ""} onChange={set(f.key)} />
            )}
          </Field>
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------ Avaliação ------------------------------ */

function RateCard({ ticketId }: { ticketId: string }) {
  const client = useQueryClient();
  const [score, setScore] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const rate = useMutation({
    mutationFn: () => api(`/api/tickets/${ticketId}/rate`, { body: { score, comment: comment || null } }),
    onSuccess: () => {
      toast.success("Obrigado pela avaliação!");
      invalidateTickets(client, ticketId);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const labels = ["", "Muito ruim", "Ruim", "Regular", "Bom", "Excelente"];
  return (
    <Card id="avaliar" className="border-accent/50 p-5">
      <h2 className="font-semibold">Como foi o atendimento?</h2>
      <p className="mt-0.5 text-sm text-muted">Sua avaliação ajuda a TI a melhorar.</p>
      <div className="mt-3 flex items-center gap-1" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setScore(n)}
            onMouseEnter={() => setHover(n)}
            aria-label={`${n} estrela(s) — ${labels[n]}`}
            className="p-0.5"
          >
            <Star className={cn("size-7", (hover || score) >= n ? "fill-accent text-accent" : "text-border-strong")} />
          </button>
        ))}
        <span className="ml-2 text-sm text-muted">{labels[hover || score]}</span>
      </div>
      {score > 0 && (
        <div className="mt-3 space-y-2">
          <Textarea rows={2} placeholder="Quer deixar um comentário? (opcional)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <Button onClick={() => rate.mutate()} loading={rate.isPending}>
            Enviar avaliação
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ---------------------------- Painel da TI ---------------------------- */

function StaffPanel({ ticket }: { ticket: TicketDetail }) {
  const { user } = useAuth();
  const queues = useQueues();
  const staff = useStaff();
  const update = useUpdateTicket(ticket.id);
  const queue = queues.data?.find((q) => q.id === ticket.queue.id);

  const patch = (data: Parameters<typeof update.mutate>[0], msg = "Chamado atualizado") =>
    update.mutate(data, {
      onSuccess: () => toast.success(msg),
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <Card>
      <CardHeader title="Atendimento" description="Alterações são salvas na hora" />
      <div className="space-y-3.5 p-4">
        {ticket.assignee?.id !== user?.id && (
          <Button variant="secondary" className="w-full" onClick={() => patch({ assigneeId: user!.id }, "Chamado assumido")} loading={update.isPending}>
            <UserRoundCheck className="size-4" /> Assumir chamado
          </Button>
        )}
        <Field label="Status" hideOptional htmlFor="s-status">
          <Select id="s-status" value={ticket.status} onChange={(e) => patch({ status: e.target.value as TicketStatus })}>
            {TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prioridade" hideOptional htmlFor="s-priority">
          <Select id="s-priority" value={ticket.priority} onChange={(e) => patch({ priority: e.target.value as (typeof PRIORITIES)[number] })}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fila (aba)" hideOptional htmlFor="s-queue">
          <Select id="s-queue" value={ticket.queue.id} onChange={(e) => patch({ queueId: e.target.value }, "Chamado movido de fila")}>
            {queues.data?.map((q) => (
              <option key={q.id} value={q.id}>
                {q.name}
              </option>
            ))}
          </Select>
        </Field>
        {queue && queue.categories.length > 0 && (
          <Field label="Categoria" hideOptional htmlFor="s-cat">
            <Select id="s-cat" value={ticket.category?.id ?? ""} onChange={(e) => patch({ categoryId: e.target.value || null })}>
              <option value="">Sem categoria</option>
              {queue.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Responsável (TI)" hideOptional htmlFor="s-assignee">
          <Select id="s-assignee" value={ticket.assignee?.id ?? ""} onChange={(e) => patch({ assigneeId: e.target.value || null })}>
            <option value="">Não atribuído</option>
            {staff.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prazo combinado" hideOptional hint="Opcional — além do SLA automático" htmlFor="s-due">
          <Input
            id="s-due"
            type="datetime-local"
            defaultValue={isoToLocalInput(ticket.dueAt)}
            key={ticket.dueAt ?? "none"}
            onBlur={(e) => {
              const iso = localInputToIso(e.target.value);
              if ((iso ? new Date(iso).getTime() : null) !== (ticket.dueAt ? new Date(ticket.dueAt).getTime() : null)) {
                patch({ dueAt: iso }, "Prazo atualizado");
              }
            }}
          />
        </Field>
      </div>
    </Card>
  );
}

/* ------------------------------- Página ------------------------------- */

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1.5 text-[13px]">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

export function TicketDetailPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { isStaff } = useAuth();
  const ticketQ = useTicket(id);
  const client = useQueryClient();
  const update = useUpdateTicket(id ?? "");

  const [completeOpen, setCompleteOpen] = useState(false);
  const [showHtml, setShowHtml] = useState(true);
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [nextStatus, setNextStatus] = useState<TicketStatus | "">("");
  const [files, setFiles] = useState<UploadedFile[]>([]);

  useEffect(() => {
    if (params.get("completar") === "1" && ticketQ.data?.permissions.canCompleteInfo) setCompleteOpen(true);
    if (params.get("avaliar") === "1" && ticketQ.data) document.getElementById("avaliar")?.scrollIntoView({ behavior: "smooth" });
  }, [params, ticketQ.data]);

  const send = useMutation({
    mutationFn: async () => {
      await api(`/api/tickets/${id}/comments`, { body: { body, internal, attachmentIds: files.map((f) => f.id) } });
      if (isStaff && nextStatus && nextStatus !== ticketQ.data?.status) {
        await update.mutateAsync({ status: nextStatus });
      }
    },
    onSuccess: () => {
      toast.success(internal ? "Nota interna salva" : "Mensagem enviada");
      setBody("");
      setFiles([]);
      setNextStatus("");
      invalidateTickets(client, id);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const timeline = useMemo(() => {
    const t = ticketQ.data;
    if (!t) return [];
    const items: { at: string; kind: "comment" | "event"; comment?: TicketComment; event?: TicketEvent }[] = [
      ...t.comments.map((c) => ({ at: c.createdAt, kind: "comment" as const, comment: c })),
      ...t.events.filter((e) => describeEvent(e)).map((e) => ({ at: e.createdAt, kind: "event" as const, event: e })),
    ];
    return items.sort((a, b) => a.at.localeCompare(b.at));
  }, [ticketQ.data]);

  if (ticketQ.isLoading) return <PageLoader />;
  if (ticketQ.error || !ticketQ.data) return <ErrorState error={ticketQ.error ?? new Error("Chamado não encontrado")} />;
  const t = ticketQ.data;

  const evidenceRows = EVIDENCE_FIELDS.map((f) => ({ f, value: t.evidence[f.key as EvidenceKey] })).filter((r) => r.value);

  return (
    <div>
      <Link to={isStaff ? "/painel" : "/meus"} className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
        <ArrowLeft className="size-4" /> {isStaff ? "Voltar ao painel" : "Meus chamados"}
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-primary">{t.protocol}</p>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight sm:text-2xl">{t.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={t.status} />
            <PriorityBadge priority={t.priority} />
            <QueueBadge queue={t.queue} />
            {t.category && <Badge>{t.category.name}</Badge>}
            <ChannelBadge channel={t.channel} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!t.firstResponseAt && t.status === "NEW" && <SlaChip state={t.sla.firstResponse} label="1ª resposta" />}
          <SlaChip state={t.sla.resolution} label="Solução" />
        </div>
      </div>

      {t.missingInfo && t.permissions.canCompleteInfo && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3">
          <p className="flex items-start gap-2 text-sm text-warning">
            <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0" />
            <span>
              <strong>Faltam informações</strong> para a TI começar o atendimento (departamento, desde quando, passo a passo…).
            </span>
          </p>
          <Button size="sm" variant="accent" onClick={() => setCompleteOpen(true)}>
            Completar agora
          </Button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {t.permissions.canRate && <RateCard ticketId={t.id} />}

          <Card>
            <CardHeader
              title="Descrição"
              description={`Aberto por ${t.requester.name} ${fromNow(t.createdAt)}`}
              actions={
                t.descriptionHtml ? (
                  <button type="button" onClick={() => setShowHtml((s) => !s)} className="text-xs text-primary hover:underline">
                    {showHtml ? "Ver texto simples" : "Ver e-mail original"}
                  </button>
                ) : undefined
              }
            />
            <div className="p-5">
              {t.descriptionHtml && showHtml ? (
                <HtmlFrame html={t.descriptionHtml} title="E-mail original" />
              ) : (
                <p className="prose-ticket text-[14px]">{t.description}</p>
              )}
              {t.aiSummary && (
                <p className="mt-4 flex items-start gap-2 rounded-md bg-accent-soft px-3 py-2 text-[13px]">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-accent" /> {t.aiSummary}
                </p>
              )}
              {t.attachments.length > 0 && <AttachmentGallery items={t.attachments} className="mt-4" />}
            </div>
          </Card>

          {evidenceRows.length > 0 && (
            <Card>
              <CardHeader title="Evidências" />
              <dl className="grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2">
                {evidenceRows.map(({ f, value }) => (
                  <div key={f.key} className={cn(f.type === "textarea" && "sm:col-span-2")}>
                    <dt className="text-xs text-muted">{f.label}</dt>
                    <dd className="prose-ticket mt-0.5 text-[14px]">{f.type === "datetime" ? formatDateTime(value) : value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}

          <section aria-label="Histórico">
            <h2 className="mb-3 text-[15px] font-semibold">Histórico</h2>
            {timeline.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma mensagem ainda.</p>
            ) : (
              <ol className="space-y-3">
                {timeline.map((item) =>
                  item.kind === "comment" && item.comment ? (
                    <CommentItem key={item.comment.id} c={item.comment} />
                  ) : item.event ? (
                    <li key={item.event.id} className="flex items-center gap-3 pl-1 text-[13px] text-muted">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-2">
                        {item.event.actor ? <span className="size-1.5 rounded-full bg-subtle" /> : <Bot className="size-3.5" />}
                      </span>
                      <span>
                        <span className="font-medium text-fg">{item.event.actor?.name ?? "Sistema"}</span> {describeEvent(item.event)}
                        <span className="ml-1.5 text-xs text-subtle" title={formatDateTime(item.event.createdAt)}>
                          · {fromNow(item.event.createdAt)}
                        </span>
                      </span>
                    </li>
                  ) : null,
                )}
              </ol>
            )}
          </section>

          {t.permissions.canComment && (
            <Card className={cn(internal && "border-note-border bg-note")}>
              <div className="space-y-3 p-4">
                <Textarea
                  rows={4}
                  placeholder={
                    internal
                      ? "Nota interna (o solicitante não vê)…"
                      : isStaff
                        ? "Responder ao solicitante…"
                        : "Escreva uma mensagem para a TI…"
                  }
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  aria-label="Mensagem"
                />
                <AttachmentUploader files={files} setFiles={setFiles} compact globalPaste />
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <div className="flex flex-wrap items-center gap-4">
                    {t.permissions.canInternalNote && <Switch checked={internal} onChange={setInternal} label="Nota interna" />}
                    {isStaff && (
                      <label className="flex items-center gap-2 text-[13px] text-muted">
                        e mudar para
                        <Select className="h-8 w-48" value={nextStatus} onChange={(e) => setNextStatus(e.target.value as TicketStatus | "")}>
                          <option value="">(manter status)</option>
                          {TICKET_STATUSES.filter((s) => s !== t.status).map((s) => (
                            <option key={s} value={s}>
                              {STATUS_LABELS[s]}
                            </option>
                          ))}
                        </Select>
                      </label>
                    )}
                  </div>
                  <Button onClick={() => send.mutate()} loading={send.isPending} disabled={!body.trim()}>
                    <Send className="size-4" /> {internal ? "Salvar nota" : "Enviar"}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>

        <aside className="space-y-5">
          {t.permissions.canEdit && <StaffPanel ticket={t} />}
          <Card>
            <CardHeader title="Detalhes" />
            <dl className="divide-y divide-border px-4 py-2">
              <Info label="Solicitante">{t.requester.name}</Info>
              <Info label="E-mail">
                <span className="break-all">{t.requester.email}</span>
              </Info>
              <Info label="Departamento">{t.department?.name ?? "—"}</Info>
              <Info label="Responsável pela demanda">{t.responsibleName ?? "—"}</Info>
              <Info label="Técnico">{t.assignee?.name ?? "Não atribuído"}</Info>
              <Info label="Canal">{CHANNEL_LABELS[t.channel]}</Info>
              <Info label="Aberto em">{formatDateTime(t.createdAt)}</Info>
              <Info label="1ª resposta">{t.firstResponseAt ? formatDateTime(t.firstResponseAt) : `até ${formatDateTime(t.firstResponseDueAt)}`}</Info>
              <Info label="Prazo de solução">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="size-3.5 text-muted" />
                  {formatDateTime(t.resolutionDueAt)}
                </span>
              </Info>
              {t.dueAt && <Info label="Prazo combinado">{formatDateTime(t.dueAt)}</Info>}
              {t.resolvedAt && <Info label="Resolvido em">{formatDateTime(t.resolvedAt)}</Info>}
              {t.satisfaction != null && (
                <Info label="Avaliação">
                  <span className="inline-flex items-center gap-0.5 text-accent">
                    {Array.from({ length: t.satisfaction }).map((_, i) => (
                      <Star key={i} className="size-3.5 fill-current" />
                    ))}
                  </span>
                </Info>
              )}
            </dl>
            {t.satisfactionComment && <p className="border-t border-border px-4 py-3 text-[13px] text-muted">“{t.satisfactionComment}”</p>}
          </Card>
          {t.permissions.canCompleteInfo && !t.missingInfo && (
            <Button variant="outline" className="w-full" onClick={() => setCompleteOpen(true)}>
              Editar informações do chamado
            </Button>
          )}
        </aside>
      </div>

      <CompleteInfoModal
        ticket={t}
        open={completeOpen}
        onClose={() => {
          setCompleteOpen(false);
          if (params.get("completar")) {
            params.delete("completar");
            setParams(params, { replace: true });
          }
        }}
      />
    </div>
  );
}
