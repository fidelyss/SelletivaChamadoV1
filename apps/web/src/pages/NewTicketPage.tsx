import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  Lightbulb,
  Mail,
  MessageSquare,
  Paperclip,
  Send,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import {
  EVIDENCE_FIELDS,
  formatProtocol,
  PRIORITIES,
  PRIORITY_LABELS,
  type EvidenceKey,
  type Priority,
  type TriageResult,
} from "@selletiva/shared";
import { AttachmentGallery, AttachmentUploader } from "@/components/Attachments";
import { PriorityBadge, QueueBadge, QueueIcon } from "@/components/TicketBadges";
import { Button, Card, ErrorState, Field, Input, PageLoader, Select, Textarea } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { invalidateTickets, useDepartments, useMeta, useQueues } from "@/lib/queries";
import type { Queue, UploadedFile } from "@/lib/types";
import { cn, formatDateTime, hexWithAlpha, localInputToIso } from "@/lib/utils";

interface FormValues {
  title: string;
  description: string;
  queueId: string;
  categoryId: string;
  departmentId: string;
  responsibleName: string;
  priority: Priority;
  occurredAtLocal: string;
  since: string;
  stepsTaken: string;
  previousBehavior: string;
  module: string;
  insurer: string;
  broker: string;
}

type FieldName = keyof FormValues;
const EVIDENCE_FORM_FIELD: Record<EvidenceKey, FieldName> = {
  occurredAt: "occurredAtLocal",
  since: "since",
  stepsTaken: "stepsTaken",
  previousBehavior: "previousBehavior",
  module: "module",
  insurer: "insurer",
  broker: "broker",
};

const PRIORITY_HELP: Record<Priority, string> = {
  LOW: "Dúvida ou melhoria",
  MEDIUM: "Atrapalha, mas dá para contornar",
  IMPORTANT: "Impede o meu trabalho",
  URGENT: "Parou várias pessoas ou afeta clientes",
};

const STEPS = ["Relato", "Detalhes", "Evidências", "Revisão"];

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex items-center gap-2 text-[13px]" aria-label="Etapas">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = step > n;
        const active = step === n;
        return (
          <li key={label} className="flex flex-1 items-center gap-2">
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                done ? "bg-success text-white" : active ? "bg-primary text-primary-fg" : "bg-surface-2 text-subtle",
              )}
              aria-current={active ? "step" : undefined}
            >
              {done ? <CircleCheck className="size-4" /> : n}
            </span>
            <span className={cn("hidden font-medium sm:inline", active ? "text-fg" : "text-muted")}>{label}</span>
            {n < STEPS.length && <span className={cn("h-px flex-1", done ? "bg-success" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}

export function NewTicketPage() {
  const { user } = useAuth();
  const queues = useQueues();
  const departments = useDepartments();
  const meta = useMeta();
  const client = useQueryClient();

  const [step, setStep] = useState(1);
  const [story, setStory] = useState("");
  const [storyError, setStoryError] = useState<string | null>(null);
  const [triage, setTriage] = useState<TriageResult | null>(null);
  const [triaging, setTriaging] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; number: number } | null>(null);

  const form = useForm<FormValues>({
    defaultValues: {
      title: "",
      description: "",
      queueId: "",
      categoryId: "",
      departmentId: user?.departmentId ?? "",
      responsibleName: user?.name ?? "",
      priority: "MEDIUM",
      occurredAtLocal: "",
      since: "",
      stepsTaken: "",
      previousBehavior: "",
      module: "",
      insurer: "",
      broker: "",
    },
  });
  const { register, watch, setValue, getValues, setError, clearErrors, formState } = form;
  const errors = formState.errors;

  const queueId = watch("queueId");
  const queue: Queue | undefined = useMemo(() => queues.data?.find((q) => q.id === queueId), [queues.data, queueId]);

  // Se a fila mudar, descarta categoria que não pertence a ela
  useEffect(() => {
    const cat = getValues("categoryId");
    if (cat && queue && !queue.categories.some((c) => c.id === cat)) setValue("categoryId", "");
  }, [queue, getValues, setValue]);

  useEffect(() => {
    if (user && !getValues("departmentId") && user.departmentId) setValue("departmentId", user.departmentId);
  }, [user, getValues, setValue]);

  if (queues.isLoading || departments.isLoading) return <PageLoader />;
  if (queues.error) return <ErrorState error={queues.error} onRetry={() => void queues.refetch()} />;

  const aiQuestions = new Map((triage?.questions ?? []).map((q) => [q.field, q.question]));
  const visibleEvidence = EVIDENCE_FIELDS.filter((f) => queue?.evidenceConfig[f.key] !== "hidden");

  /* ------------------------------ Passo 1 ------------------------------ */
  const runTriage = async () => {
    if (story.trim().length < 10) {
      setStoryError("Conte um pouco mais (pelo menos 10 caracteres).");
      return;
    }
    setStoryError(null);
    setTriaging(true);
    let result: TriageResult | null = null;
    try {
      result = await api<TriageResult>("/api/ai/triage", { body: { text: story.trim() } });
    } catch {
      result = null; // segue sem sugestão
    }
    setTriaging(false);
    setTriage(result);
    if (!getValues("description")) setValue("description", story.trim());
    if (result) {
      setValue("title", result.title);
      if (result.queueId) setValue("queueId", result.queueId);
      setValue("categoryId", result.categoryId ?? "");
      setValue("priority", result.priority);
    } else if (!getValues("queueId")) {
      const def = queues.data?.find((q) => q.isDefault) ?? queues.data?.[0];
      if (def) setValue("queueId", def.id);
    }
    setStep(2);
  };

  /* ------------------------------ Passo 2 ------------------------------ */
  const validateDetails = (): boolean => {
    clearErrors();
    const v = getValues();
    let ok = true;
    const fail = (name: FieldName, message: string) => {
      setError(name, { message });
      ok = false;
    };
    if (v.title.trim().length < 5) fail("title", "Escreva um assunto com pelo menos 5 caracteres");
    if (v.description.trim().length < 10) fail("description", "Conte com mais detalhes (mínimo 10 caracteres)");
    if (!v.queueId) fail("queueId", "Escolha o tipo do chamado");
    if (!v.departmentId) fail("departmentId", "Informe o departamento");
    if (v.responsibleName.trim().length < 3) fail("responsibleName", "Informe o nome do responsável");
    if (queue) {
      for (const f of EVIDENCE_FIELDS) {
        if (queue.evidenceConfig[f.key] === "required" && !String(v[EVIDENCE_FORM_FIELD[f.key]] ?? "").trim()) {
          fail(EVIDENCE_FORM_FIELD[f.key], "Campo obrigatório para este tipo de chamado");
        }
      }
    }
    if (!ok) {
      const first = document.querySelector("[aria-invalid='true']") as HTMLElement | null;
      first?.focus();
    }
    return ok;
  };

  /* ------------------------------ Envio -------------------------------- */
  const submit = async () => {
    if (!validateDetails()) {
      setStep(2);
      return;
    }
    const v = getValues();
    setSubmitting(true);
    setServerError(null);
    const hidden = (k: EvidenceKey) => queue?.evidenceConfig[k] === "hidden";
    try {
      const res = await api<{ id: string; number: number }>("/api/tickets", {
        body: {
          title: v.title.trim(),
          description: v.description.trim(),
          queueId: v.queueId,
          categoryId: v.categoryId || null,
          departmentId: v.departmentId,
          responsibleName: v.responsibleName.trim(),
          priority: v.priority,
          occurredAt: hidden("occurredAt") ? null : localInputToIso(v.occurredAtLocal),
          since: hidden("since") ? null : v.since || null,
          stepsTaken: hidden("stepsTaken") ? null : v.stepsTaken || null,
          previousBehavior: hidden("previousBehavior") ? null : v.previousBehavior || null,
          module: hidden("module") ? null : v.module || null,
          insurer: hidden("insurer") ? null : v.insurer || null,
          broker: hidden("broker") ? null : v.broker || null,
          attachmentIds: files.map((f) => f.id),
          aiSuggestion: triage ? { ...triage } : null,
        },
      });
      setCreated(res);
      invalidateTickets(client);
    } catch (err) {
      setServerError(errorMessage(err));
      if (err instanceof ApiError && err.details?.missing?.length) setStep(2);
    } finally {
      setSubmitting(false);
    }
  };

  /* ------------------------------ Sucesso ------------------------------ */
  if (created) {
    return (
      <div className="mx-auto max-w-xl py-8 text-center">
        <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
          <CircleCheck className="size-9" />
        </div>
        <h1 className="text-2xl font-semibold">Chamado aberto!</h1>
        <p className="mt-2 text-muted">Guarde o protocolo. Você também recebe a confirmação por e-mail.</p>
        <p className="mt-5 inline-block rounded-lg border border-border bg-surface px-6 py-3 font-mono text-2xl font-semibold tracking-wider text-primary">
          {formatProtocol(created.number)}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link to={`/chamados/${created.id}`}>
            <Button>Acompanhar chamado</Button>
          </Link>
          <Button variant="outline" onClick={() => window.location.assign("/novo")}>
            Abrir outro chamado
          </Button>
          <Link to="/meus">
            <Button variant="ghost">Meus chamados</Button>
          </Link>
        </div>
      </div>
    );
  }

  const v = watch();
  const department = departments.data?.find((d) => d.id === v.departmentId);
  const category = queue?.categories.find((c) => c.id === v.categoryId);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Abrir chamado para a TI</h1>
        <p className="mt-1 text-sm text-muted">Sistemas, relatórios e automações da Selletiva.</p>
      </div>
      <Stepper step={step} />

      {step === 1 && (
        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex gap-3 rounded-lg bg-primary-soft p-4 text-[14px] text-primary">
            <MessageSquare className="mt-0.5 size-5 shrink-0" />
            <p>
              <strong>Você está abrindo um chamado para a equipe de TI da Selletiva.</strong> Quanto mais evidências, mais rápido
              resolvemos. Conte com suas palavras o que está acontecendo.
            </p>
          </div>
          <Field label="Conte do que se trata" required error={storyError ?? undefined} htmlFor="story">
            <Textarea
              id="story"
              autoFocus
              rows={7}
              value={story}
              onChange={(e) => setStory(e.target.value)}
              aria-invalid={!!storyError}
              placeholder="Ex.: O relatório de comissões não carrega desde hoje ao meio-dia. Eu entro em Relatórios > Comissões, coloco o filtro de novembro e clico em Gerar, mas fica carregando."
            />
          </Field>
          <div className="mt-3 flex items-start gap-2 text-[13px] text-muted">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-accent" />
            <span>Dica: diga o que aconteceu, quando começou, em qual tela e como você estava fazendo.</span>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            {meta.data?.mailboxAddress ? (
              <p className="flex items-center gap-1.5 text-xs text-subtle">
                <Mail className="size-3.5" /> Prefere e-mail? Envie para <strong className="text-muted">{meta.data.mailboxAddress}</strong> com
                [SMART], [RELATORIO] ou [AUTOMACAO] no assunto.
              </p>
            ) : (
              <span />
            )}
            <Button size="lg" onClick={() => void runTriage()} loading={triaging}>
              {triaging ? "Analisando seu relato…" : "Continuar"} {!triaging && <ArrowRight className="size-4" />}
            </Button>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card className="p-5 sm:p-6">
          {triage && (
            <div className="mb-5 flex items-start gap-2 rounded-lg border border-accent/40 bg-accent-soft px-3 py-2.5 text-[13px]">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-accent" />
              <span>
                <strong>{triage.source === "ai" ? "Sugestão da IA" : "Sugestão automática"}:</strong> já preenchemos o assunto, o tipo
                e a prioridade a partir do seu relato. Confira e ajuste se precisar
                {aiQuestions.size ? " — e responda às perguntas destacadas abaixo." : "."}
              </span>
            </div>
          )}
          {serverError && (
            <div role="alert" className="mb-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
              {serverError}
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="mb-2 text-[13px] font-medium">
              Tipo do chamado <span className="text-danger">*</span>
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {queues.data?.map((q) => {
                const active = q.id === queueId;
                return (
                  <label
                    key={q.id}
                    className={cn(
                      "flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors",
                      active ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-border-strong",
                    )}
                  >
                    <input type="radio" value={q.id} className="sr-only" {...register("queueId")} />
                    <span
                      className="flex size-9 shrink-0 items-center justify-center rounded-md"
                      style={{ background: hexWithAlpha(q.color, 0.14), color: q.color }}
                    >
                      <QueueIcon name={q.icon} className="size-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{q.isDefault ? "Não sei / Outros" : q.name}</span>
                      <span className="line-clamp-2 block text-xs text-muted">
                        {q.isDefault ? "Não encontrou o tipo certo? A TI classifica para você." : q.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {errors.queueId && <p className="text-xs text-danger">{errors.queueId.message}</p>}
          </fieldset>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="Assunto" required error={errors.title?.message} className="sm:col-span-2" htmlFor="title">
              <Input id="title" maxLength={160} aria-invalid={!!errors.title} {...register("title")} />
            </Field>
            {queue && queue.categories.length > 0 && (
              <Field label="Categoria" htmlFor="categoryId">
                <Select id="categoryId" {...register("categoryId")}>
                  <option value="">Selecione…</option>
                  {queue.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Departamento" required error={errors.departmentId?.message} htmlFor="departmentId">
              <Select id="departmentId" aria-invalid={!!errors.departmentId} {...register("departmentId")}>
                <option value="">Selecione…</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Nome do responsável"
              required
              hint="Quem acompanha esta demanda na sua área"
              error={errors.responsibleName?.message}
              htmlFor="responsibleName"
            >
              <Input id="responsibleName" aria-invalid={!!errors.responsibleName} {...register("responsibleName")} />
            </Field>
            <Field label="Descrição" required error={errors.description?.message} className="sm:col-span-2" htmlFor="description">
              <Textarea id="description" rows={5} aria-invalid={!!errors.description} {...register("description")} />
            </Field>
          </div>

          <fieldset className="mt-5">
            <legend className="mb-2 text-[13px] font-medium">Prioridade</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[...PRIORITIES].reverse().map((p) => (
                <label
                  key={p}
                  className={cn(
                    "cursor-pointer rounded-lg border px-3 py-2 transition-colors",
                    v.priority === p ? "border-primary bg-primary-soft" : "border-border hover:border-border-strong",
                  )}
                >
                  <input type="radio" value={p} className="sr-only" {...register("priority")} />
                  <PriorityBadge priority={p} />
                  <span className="mt-0.5 block text-[11px] leading-tight text-muted">{PRIORITY_HELP[p]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {visibleEvidence.length > 0 && (
            <div className="mt-6 border-t border-border pt-5">
              <h2 className="text-[15px] font-semibold">Perguntas para ajudar a TI</h2>
              <p className="mb-4 text-[13px] text-muted">
                Essas respostas economizam idas e vindas: com a hora e o passo a passo, muitas vezes resolvemos em minutos.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                {visibleEvidence.map((f) => {
                  const name = EVIDENCE_FORM_FIELD[f.key];
                  const required = queue?.evidenceConfig[f.key] === "required";
                  const question = aiQuestions.get(f.key);
                  const wide = f.type === "textarea";
                  return (
                    <Field
                      key={f.key}
                      label={f.label}
                      required={required}
                      hint={f.help}
                      error={errors[name]?.message}
                      className={cn(wide && "sm:col-span-2")}
                      htmlFor={f.key}
                      highlight={
                        question ? (
                          <p className="flex items-start gap-1.5 rounded-md bg-accent-soft px-2.5 py-1.5 text-[13px]">
                            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent" />
                            {question}
                          </p>
                        ) : undefined
                      }
                    >
                      {f.type === "datetime" ? (
                        <Input id={f.key} type="datetime-local" aria-invalid={!!errors[name]} {...register(name)} />
                      ) : f.type === "textarea" ? (
                        <Textarea id={f.key} rows={3} placeholder={f.placeholder} aria-invalid={!!errors[name]} {...register(name)} />
                      ) : (
                        <Input id={f.key} placeholder={f.placeholder} aria-invalid={!!errors[name]} {...register(name)} />
                      )}
                    </Field>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-6 flex justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep(1)}>
              <ArrowLeft className="size-4" /> Voltar
            </Button>
            <Button onClick={() => validateDetails() && setStep(3)}>
              Continuar <ArrowRight className="size-4" />
            </Button>
          </div>
        </Card>
      )}

      {step === 3 && (
        <Card className="p-5 sm:p-6">
          <h2 className="text-[15px] font-semibold">Evidências</h2>
          <p className="mb-4 text-[13px] text-muted">
            A ideia é que você coloque o máximo de evidência: prints da tela com o erro, a mensagem que apareceu, a planilha com o
            dado errado. Você pode colar um print com <strong>Ctrl+V</strong> em qualquer lugar desta etapa.
          </p>
          <AttachmentUploader files={files} setFiles={setFiles} globalPaste />
          <div className="mt-6 flex justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep(2)}>
              <ArrowLeft className="size-4" /> Voltar
            </Button>
            <Button onClick={() => setStep(4)}>
              {files.length ? "Continuar" : "Continuar sem anexos"} <ArrowRight className="size-4" />
            </Button>
          </div>
        </Card>
      )}

      {step === 4 && (
        <Card className="p-5 sm:p-6">
          <h2 className="mb-4 text-[15px] font-semibold">Confira antes de enviar</h2>
          {serverError && (
            <div role="alert" className="mb-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
              {serverError}
            </div>
          )}
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted">Assunto</dt>
              <dd className="font-medium">{v.title}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Tipo</dt>
              <dd className="mt-0.5">{queue && <QueueBadge queue={queue} />}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Categoria</dt>
              <dd>{category?.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Departamento</dt>
              <dd>{department?.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Responsável</dt>
              <dd>{v.responsibleName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Prioridade</dt>
              <dd>
                {PRIORITY_LABELS[v.priority]} <span className="text-xs text-muted">— {PRIORITY_HELP[v.priority]}</span>
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted">Descrição</dt>
              <dd className="prose-ticket">{v.description}</dd>
            </div>
            {visibleEvidence.map((f) => {
              const raw = String(v[EVIDENCE_FORM_FIELD[f.key]] ?? "").trim();
              if (!raw) return null;
              const shown = f.type === "datetime" ? formatDateTime(new Date(raw)) : raw;
              return (
                <div key={f.key} className={cn(f.type === "textarea" && "sm:col-span-2")}>
                  <dt className="text-xs text-muted">{f.label}</dt>
                  <dd className="prose-ticket">{shown}</dd>
                </div>
              );
            })}
            <div className="sm:col-span-2">
              <dt className="mb-1 flex items-center gap-1 text-xs text-muted">
                <Paperclip className="size-3.5" /> Anexos ({files.length})
              </dt>
              <dd>{files.length ? <AttachmentGallery items={files} /> : <span className="text-muted">Nenhum anexo</span>}</dd>
            </div>
          </dl>
          <div className="mt-6 flex justify-between gap-2">
            <Button variant="ghost" onClick={() => setStep(3)}>
              <ArrowLeft className="size-4" /> Voltar
            </Button>
            <Button size="lg" variant="accent" onClick={() => void submit()} loading={submitting}>
              <Send className="size-4" /> Abrir chamado
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
