import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, Pencil, Plus, X } from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import {
  DEFAULT_EVIDENCE_CONFIG,
  EVIDENCE_FIELDS,
  normalizeTag,
  type EvidenceConfig,
  type EvidenceMode,
  type QueueUpsertInput,
} from "@selletiva/shared";
import { QUEUE_ICON_NAMES, QueueIcon } from "@/components/TicketBadges";
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Modal, PageLoader, Select, Switch, Textarea } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { qk, useStaff } from "@/lib/queries";
import type { AdminQueue } from "@/lib/types";
import { cn, hexWithAlpha } from "@/lib/utils";

const MODE_LABELS: Record<EvidenceMode, string> = { required: "Obrigatório", optional: "Opcional", hidden: "Oculto" };

function TestSubject() {
  const [subject, setSubject] = useState("[SMART] Relatório de comissões não carrega");
  const test = useMutation({
    mutationFn: () =>
      api<{ queue: { key: string; name: string } | null; matchedTag: string | null; usedDefault: boolean; title: string; ticketNumber: number | null }>(
        "/api/admin/queues/test-subject",
        { body: { subject } },
      ),
  });
  const r = test.data;
  return (
    <Card>
      <CardHeader title="Testar assunto" description="Veja para qual aba um e-mail iria antes de divulgar uma tag nova" />
      <div className="space-y-3 p-4">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            test.mutate();
          }}
        >
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Assunto do e-mail" className="flex-1" />
          <Button type="submit" variant="secondary" loading={test.isPending}>
            <FlaskConical className="size-4" /> Testar
          </Button>
        </form>
        {r && (
          <div className="rounded-md border border-border bg-surface-2 px-3 py-2.5 text-[13px]">
            {r.ticketNumber ? (
              <p>
                É uma <strong>resposta ao chamado #{r.ticketNumber}</strong> (vira comentário, se o remetente for o solicitante ou da TI).
              </p>
            ) : null}
            <p>
              Vai para a aba <strong>{r.queue?.name ?? "—"}</strong>{" "}
              {r.usedDefault ? (
                <span className="text-warning">(nenhuma tag reconhecida → fila de triagem)</span>
              ) : (
                <span className="text-success">(tag reconhecida: “{r.matchedTag}”)</span>
              )}
            </p>
            <p className="mt-1 text-muted">
              Assunto do chamado: <strong className="text-fg">{r.title}</strong>
            </p>
          </div>
        )}
        {test.error && <p className="text-sm text-danger">{errorMessage(test.error)}</p>}
      </div>
    </Card>
  );
}

function AliasInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft
      .split(/[,;]/)
      .map((p) => p.replace(/[[\]"'“”]/g, "").trim())
      .filter(Boolean);
    const next = [...value];
    for (const p of parts) if (!next.some((v) => normalizeTag(v) === normalizeTag(p))) next.push(p);
    onChange(next);
    setDraft("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2 py-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
      {value.map((a) => (
        <span key={a} className="inline-flex items-center gap-1 rounded bg-primary-soft px-1.5 py-0.5 font-mono text-xs text-primary">
          [{a}]
          <button type="button" onClick={() => onChange(value.filter((v) => v !== a))} aria-label={`Remover ${a}`}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => draft && add()}
        placeholder={value.length ? "" : "Ex.: SISTEMA, Selletiva Smart"}
        className="min-w-32 flex-1 bg-transparent text-sm outline-none"
        aria-label="Adicionar tag"
      />
    </div>
  );
}

function CategoriesEditor({ queue }: { queue: AdminQueue }) {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["admin-queues"] });
    void client.invalidateQueries({ queryKey: qk.queues });
  };
  const create = useMutation({
    mutationFn: () => api("/api/admin/categories", { body: { queueId: queue.id, name } }),
    onSuccess: () => {
      setName("");
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: (c: AdminQueue["categories"][number]) =>
      api(`/api/admin/categories/${c.id}`, { method: "PUT", body: { queueId: queue.id, name: c.name, active: !c.active } }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {queue.categories.length === 0 && <span className="text-xs text-muted">Nenhuma categoria.</span>}
        {queue.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => toggle.mutate(c)}
            title={c.active ? "Clique para desativar" : "Clique para reativar"}
            className={cn("rounded-full border px-2.5 py-0.5 text-xs", c.active ? "border-border-strong" : "border-dashed text-subtle line-through")}
          >
            {c.name}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length >= 2) create.mutate();
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nova categoria" className="h-8" aria-label="Nova categoria" />
        <Button type="submit" size="sm" variant="outline" loading={create.isPending}>
          Adicionar
        </Button>
      </form>
    </div>
  );
}

type Draft = Omit<QueueUpsertInput, "evidenceConfig" | "aliases" | "sortOrder"> & {
  evidenceConfig: EvidenceConfig;
  aliases: string[];
  sortOrder: number;
};

const emptyDraft = (): Draft => ({
  key: "",
  name: "",
  description: "",
  color: "#1F4E9D",
  icon: "inbox",
  aliases: [],
  defaultAssigneeId: null,
  active: true,
  isDefault: false,
  sortOrder: 100,
  evidenceConfig: { ...DEFAULT_EVIDENCE_CONFIG },
});

function QueueEditor({ queue, open, onClose }: { queue: AdminQueue | null; open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const staff = useStaff();
  const [draft, setDraft] = useState<Draft>(emptyDraft);

  useEffect(() => {
    if (!open) return;
    setDraft(
      queue
        ? {
            key: queue.key,
            name: queue.name,
            description: queue.description ?? "",
            color: queue.color,
            icon: queue.icon,
            aliases: queue.aliases.filter((a) => normalizeTag(a) !== queue.key),
            defaultAssigneeId: queue.defaultAssigneeId,
            active: queue.active,
            isDefault: queue.isDefault,
            sortOrder: queue.sortOrder,
            evidenceConfig: queue.evidenceConfig,
          }
        : emptyDraft(),
    );
  }, [open, queue]);

  const save = useMutation({
    mutationFn: () =>
      api(queue ? `/api/admin/queues/${queue.id}` : "/api/admin/queues", {
        method: queue ? "PUT" : "POST",
        body: { ...draft, description: draft.description || null },
      }),
    onSuccess: () => {
      toast.success(queue ? "Fila atualizada" : "Fila criada");
      void client.invalidateQueries({ queryKey: ["admin-queues"] });
      void client.invalidateQueries({ queryKey: qk.queues });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const keyPreview = normalizeTag(draft.key);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={queue ? `Editar fila ${queue.name}` : "Nova fila (aba)"}
      description="Cada fila é uma aba do painel. As tags no assunto do e-mail direcionam o chamado para ela."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!draft.name || keyPreview.length < 2}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome da aba" required htmlFor="q-name">
          <Input id="q-name" value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="Ex.: Relatórios" />
        </Field>
        <Field label="Tag principal" required hint={keyPreview ? `No assunto: [${keyPreview}]` : "Letras e números, ex.: RELATORIO"} htmlFor="q-key">
          <Input id="q-key" value={draft.key} onChange={(e) => set("key", e.target.value)} placeholder="RELATORIO" className="font-mono uppercase" />
        </Field>
        <Field label="Outras tags aceitas" hint="Enter para adicionar. Maiúsculas, acentos e aspas são ignorados na comparação." className="sm:col-span-2">
          <AliasInput value={draft.aliases} onChange={(v) => set("aliases", v)} />
        </Field>
        <Field label="Descrição" hint="Aparece para o usuário ao escolher o tipo do chamado" className="sm:col-span-2" htmlFor="q-desc">
          <Textarea id="q-desc" rows={2} value={draft.description ?? ""} onChange={(e) => set("description", e.target.value)} />
        </Field>
        <Field label="Cor" required htmlFor="q-color">
          <div className="flex gap-2">
            <input
              id="q-color"
              type="color"
              value={draft.color}
              onChange={(e) => set("color", e.target.value.toUpperCase())}
              className="h-9 w-12 cursor-pointer rounded border border-border-strong bg-surface"
            />
            <Input value={draft.color} onChange={(e) => set("color", e.target.value)} className="font-mono" aria-label="Cor em hexadecimal" />
          </div>
        </Field>
        <Field label="Ícone" required>
          <div className="flex flex-wrap gap-1.5">
            {QUEUE_ICON_NAMES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => set("icon", n)}
                aria-label={n}
                aria-pressed={draft.icon === n}
                className={cn("rounded-md border p-2", draft.icon === n ? "border-primary bg-primary-soft text-primary" : "border-border text-muted")}
              >
                <QueueIcon name={n} className="size-4" />
              </button>
            ))}
          </div>
        </Field>
        <Field label="Responsável padrão" hint="Recebe os chamados novos da fila" htmlFor="q-assignee">
          <Select id="q-assignee" value={draft.defaultAssigneeId ?? ""} onChange={(e) => set("defaultAssigneeId", e.target.value || null)}>
            <option value="">Ninguém (fica em “Não atribuídos”)</option>
            {staff.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ordem" hint="Posição da aba no painel" htmlFor="q-order">
          <Input id="q-order" type="number" min={0} max={999} value={draft.sortOrder} onChange={(e) => set("sortOrder", Number(e.target.value))} />
        </Field>
        <div className="flex flex-wrap gap-6 sm:col-span-2">
          <Switch checked={draft.active ?? true} onChange={(v) => set("active", v)} label="Ativa" />
          <Switch checked={draft.isDefault ?? false} onChange={(v) => set("isDefault", v)} label="Fila de triagem (recebe e-mails sem tag)" />
        </div>

        <div className="sm:col-span-2">
          <p className="mb-2 text-[13px] font-medium">Perguntas de evidência no portal</p>
          <div className="overflow-hidden rounded-md border border-border">
            {EVIDENCE_FIELDS.map((f) => (
              <div key={f.key} className="flex items-center justify-between gap-3 border-b border-border px-3 py-2 last:border-b-0">
                <span className="text-[13px]">{f.label}</span>
                <Select
                  className="h-8 w-36"
                  value={draft.evidenceConfig[f.key]}
                  onChange={(e) => set("evidenceConfig", { ...draft.evidenceConfig, [f.key]: e.target.value as EvidenceMode })}
                  aria-label={`Configuração de ${f.label}`}
                >
                  {(Object.keys(MODE_LABELS) as EvidenceMode[]).map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </div>
            ))}
          </div>
        </div>

        {queue && (
          <div className="sm:col-span-2">
            <p className="mb-2 text-[13px] font-medium">Categorias</p>
            <CategoriesEditor queue={queue} />
          </div>
        )}
      </div>
    </Modal>
  );
}

export function QueuesAdmin() {
  const queues = useQuery({ queryKey: ["admin-queues"], queryFn: () => api<AdminQueue[]>("/api/admin/queues") });
  const [editing, setEditing] = useState<AdminQueue | null>(null);
  const [creating, setCreating] = useState(false);

  if (queues.isLoading) return <PageLoader />;
  if (queues.error) return <ErrorState error={queues.error} onRetry={() => void queues.refetch()} />;
  const current = editing ? queues.data?.find((q) => q.id === editing.id) ?? editing : null;

  return (
    <div className="space-y-5">
      <TestSubject />
      <Card>
        <CardHeader
          title="Filas e tags"
          description="O padrão continua o mesmo: [TAG] no assunto do e-mail direciona para a aba."
          actions={
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Nova fila
            </Button>
          }
        />
        <ul className="divide-y divide-border">
          {queues.data?.map((q) => (
            <li key={q.id} className={cn("flex flex-wrap items-center gap-4 px-5 py-3.5", !q.active && "opacity-60")}>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg" style={{ background: hexWithAlpha(q.color, 0.14), color: q.color }}>
                <QueueIcon name={q.icon} className="size-5" />
              </span>
              <div className="min-w-56 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {q.name}
                  {q.isDefault && <Badge tone="warning">Triagem</Badge>}
                  {!q.active && <Badge>Inativa</Badge>}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {q.isDefault && q.aliases.length === 0 ? (
                    <span className="text-xs text-muted">Recebe e-mails sem tag reconhecida</span>
                  ) : (
                    q.aliases.map((a) => (
                      <span key={a} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
                        [{a}]
                      </span>
                    ))
                  )}
                </div>
              </div>
              <div className="text-xs text-muted">
                <p>Responsável: {q.defaultAssignee?.name ?? "—"}</p>
                <p>
                  {q.categories.filter((c) => c.active).length} categorias · {q.ticketCount} chamados
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setEditing(q)}>
                <Pencil className="size-3.5" /> Editar
              </Button>
            </li>
          ))}
        </ul>
      </Card>
      <QueueEditor queue={current} open={!!editing || creating} onClose={() => (setEditing(null), setCreating(false))} />
    </div>
  );
}
