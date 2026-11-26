import { useQueryClient } from "@tanstack/react-query";
import { Columns3, Funnel, Inbox, List, RefreshCw, Search, X } from "lucide-react";
import { useMemo, useState, type DragEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  PRIORITIES,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TICKET_STATUSES,
  type TicketStatus,
  type TicketView,
} from "@selletiva/shared";
import { PriorityBadge, QueueBadge, SlaChip } from "@/components/TicketBadges";
import { Pagination, TicketTable } from "@/components/TicketTable";
import { Avatar, Button, Card, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton, Tabs, type TabItem } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { invalidateTickets, useCounts, useDepartments, useQueues, useStaff, useTickets } from "@/lib/queries";
import type { TicketSummary } from "@/lib/types";
import { cn, fromNow, storageGet, storageSet } from "@/lib/utils";

const FIXED_TABS: { id: TicketView; label: string }[] = [
  { id: "open", label: "Todos abertos" },
  { id: "mine", label: "Meus" },
  { id: "unassigned", label: "Não atribuídos" },
  { id: "sla-risk", label: "SLA em risco" },
  { id: "closed", label: "Encerrados" },
];

const KANBAN_COLUMNS: TicketStatus[] = ["NEW", "IN_PROGRESS", "WAITING_USER", "WAITING_THIRD_PARTY", "RESOLVED"];

function KanbanBoard({ items, onMove }: { items: TicketSummary[]; onMove: (t: TicketSummary, status: TicketStatus) => void }) {
  const navigate = useNavigate();
  const [over, setOver] = useState<TicketStatus | null>(null);
  const byStatus = useMemo(() => {
    const map = new Map<TicketStatus, TicketSummary[]>(KANBAN_COLUMNS.map((s) => [s, []]));
    for (const t of items) map.get(t.status)?.push(t);
    return map;
  }, [items]);

  const onDrop = (e: DragEvent, status: TicketStatus) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/ticket-id");
    const t = items.find((i) => i.id === id);
    if (t && t.status !== status) onMove(t, status);
  };

  return (
    <div className="scrollbar-thin grid auto-cols-[minmax(260px,1fr)] grid-flow-col gap-3 overflow-x-auto p-3">
      {KANBAN_COLUMNS.map((status) => {
        const list = byStatus.get(status) ?? [];
        return (
          <section
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(status);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => onDrop(e, status)}
            className={cn(
              "flex min-h-64 flex-col rounded-lg border bg-surface-2 transition-colors",
              over === status ? "border-primary bg-primary-soft" : "border-border",
            )}
            aria-label={STATUS_LABELS[status]}
          >
            <header className="flex items-center justify-between px-3 py-2.5 text-[13px] font-semibold">
              {STATUS_LABELS[status]}
              <span className="rounded-full bg-surface px-2 text-xs text-muted">{list.length}</span>
            </header>
            <div className="flex-1 space-y-2 px-2 pb-2">
              {list.map((t) => (
                <article
                  key={t.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/ticket-id", t.id)}
                  onClick={() => navigate(`/chamados/${t.id}`)}
                  className="cursor-grab rounded-md border border-border bg-surface p-3 shadow-sm hover:border-border-strong active:cursor-grabbing"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-primary">{t.protocol}</span>
                    <PriorityBadge priority={t.priority} compact />
                  </div>
                  <p className="mt-1 line-clamp-2 text-[13px] font-medium">{t.title}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <QueueBadge queue={t.queue} />
                    {status !== "RESOLVED" && t.sla.resolution !== "ok" && <SlaChip state={t.sla.resolution} />}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
                    <span className="truncate">{t.requester.name}</span>
                    {t.assignee ? <Avatar name={t.assignee.name} className="size-5 text-[9px]" /> : <span>sem resp.</span>}
                  </div>
                  <p className="mt-1 text-[11px] text-subtle">{fromNow(t.lastActivityAt)}</p>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function PanelPage() {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const queues = useQueues();
  const counts = useCounts();
  const departments = useDepartments();
  const staff = useStaff();

  const tab = params.get("aba") ?? "open";
  const [layout, setLayout] = useState<"list" | "kanban">(() => (storageGet("panel-layout") === "kanban" ? "kanban" : "list"));
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({ status: "", priority: "", departmentId: "", assigneeId: "", q: "" });
  const [page, setPage] = useState(1);

  const isQueueTab = tab.startsWith("fila:");
  const view: TicketView = isQueueTab ? "open" : ((FIXED_TABS.find((t) => t.id === tab)?.id ?? "open") as TicketView);
  const queueId = isQueueTab ? tab.slice(5) : undefined;
  const kanban = layout === "kanban" && view !== "closed";

  const tickets = useTickets({
    view,
    queueId,
    status: filters.status || undefined,
    priority: filters.priority || undefined,
    departmentId: filters.departmentId || undefined,
    assigneeId: filters.assigneeId || undefined,
    q: filters.q || undefined,
    page: kanban ? 1 : page,
    pageSize: kanban ? 200 : 50,
  });

  const tabs: TabItem[] = [
    { id: "open", label: "Todos abertos", count: counts.data?.open },
    ...(queues.data ?? []).map((q) => ({
      id: `fila:${q.id}`,
      label: q.isDefault ? `${q.name}` : q.name,
      color: q.color,
      count: counts.data?.queues[q.id] ?? 0,
    })),
    { id: "mine", label: "Meus", count: counts.data?.mine },
    { id: "unassigned", label: "Não atribuídos", count: counts.data?.unassigned },
    { id: "sla-risk", label: "SLA em risco", count: counts.data?.slaRisk },
    { id: "closed", label: "Encerrados" },
  ];

  const setTab = (id: string) => {
    setParams(id === "open" ? {} : { aba: id }, { replace: true });
    setPage(1);
  };
  const setFilter = (k: keyof typeof filters, v: string) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  };
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const currentQueue = queues.data?.find((q) => q.id === queueId);

  const moveTicket = async (t: TicketSummary, status: TicketStatus) => {
    try {
      await api(`/api/tickets/${t.id}`, { method: "PATCH", body: { status } });
      toast.success(`${t.protocol} → ${STATUS_LABELS[status]}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      invalidateTickets(client, t.id);
    }
  };

  return (
    <div>
      <PageHeader
        title="Painel da TI"
        description={
          currentQueue
            ? `Fila ${currentQueue.name}${currentQueue.aliases?.length ? ` · tags: ${currentQueue.aliases.map((a) => `[${a}]`).join(" ")}` : ""}`
            : "Chamados por fila, no mesmo padrão das abas que a equipe já usa."
        }
        actions={
          <>
            <div className="inline-flex rounded-md border border-border-strong bg-surface p-0.5" role="group" aria-label="Visualização">
              <button
                type="button"
                onClick={() => {
                  setLayout("list");
                  storageSet("panel-layout", "list");
                }}
                className={cn("inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[13px]", layout === "list" ? "bg-primary text-primary-fg" : "text-muted")}
                aria-pressed={layout === "list"}
              >
                <List className="size-4" /> Lista
              </button>
              <button
                type="button"
                onClick={() => {
                  setLayout("kanban");
                  storageSet("panel-layout", "kanban");
                }}
                className={cn("inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[13px]", layout === "kanban" ? "bg-primary text-primary-fg" : "text-muted")}
                aria-pressed={layout === "kanban"}
              >
                <Columns3 className="size-4" /> Kanban
              </button>
            </div>
            <Button variant="outline" size="icon" onClick={() => invalidateTickets(client)} aria-label="Atualizar">
              <RefreshCw className={cn("size-4", tickets.isFetching && "animate-spin")} />
            </Button>
          </>
        }
      />

      <Card>
        <div className="px-3">
          <Tabs items={tabs} value={tab} onChange={setTab} />
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
          <div className="relative min-w-56 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-subtle" />
            <Input
              className="pl-8"
              placeholder="Buscar protocolo, assunto, solicitante, seguradora…"
              value={filters.q}
              onChange={(e) => setFilter("q", e.target.value)}
            />
          </div>
          <Button variant={showFilters || activeFilters ? "secondary" : "outline"} onClick={() => setShowFilters((s) => !s)}>
            <Funnel className="size-4" /> Filtros {activeFilters ? `(${activeFilters})` : ""}
          </Button>
          {activeFilters > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setFilters({ status: "", priority: "", departmentId: "", assigneeId: "", q: "" })}>
              <X className="size-4" /> Limpar
            </Button>
          )}
        </div>

        {showFilters && (
          <div className="grid gap-3 border-b border-border bg-surface-2 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select aria-label="Status" value={filters.status} onChange={(e) => setFilter("status", e.target.value)}>
              <option value="">Todos os status</option>
              {TICKET_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <Select aria-label="Prioridade" value={filters.priority} onChange={(e) => setFilter("priority", e.target.value)}>
              <option value="">Todas as prioridades</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </Select>
            <Select aria-label="Departamento" value={filters.departmentId} onChange={(e) => setFilter("departmentId", e.target.value)}>
              <option value="">Todos os departamentos</option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Responsável" value={filters.assigneeId} onChange={(e) => setFilter("assigneeId", e.target.value)}>
              <option value="">Todos os responsáveis</option>
              {staff.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
        )}

        {tickets.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : tickets.error ? (
          <div className="p-4">
            <ErrorState error={tickets.error} onRetry={() => void tickets.refetch()} />
          </div>
        ) : !tickets.data?.items.length && !kanban ? (
          <EmptyState
            icon={<Inbox className="size-6" />}
            title="Nenhum chamado por aqui"
            description={activeFilters ? "Tente remover alguns filtros." : "Quando chegar um chamado nesta aba ele aparece na hora."}
          />
        ) : kanban ? (
          <KanbanBoard items={tickets.data?.items ?? []} onMove={(t, s) => void moveTicket(t, s)} />
        ) : (
          <>
            <TicketTable items={tickets.data?.items ?? []} staff showQueue={!isQueueTab} />
            <div className="border-t border-border">
              <Pagination page={page} pageSize={tickets.data?.pageSize ?? 50} total={tickets.data?.total ?? 0} onChange={setPage} />
            </div>
          </>
        )}
      </Card>
      {kanban && <p className="mt-2 text-xs text-muted">Arraste os cartões entre as colunas para mudar o status.</p>}
    </div>
  );
}
