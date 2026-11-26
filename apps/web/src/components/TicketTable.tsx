import { MessageSquare, Paperclip, TriangleExclamationPoint } from "lucide-react";
import { useNavigate } from "react-router";
import type { TicketSummary } from "@/lib/types";
import { cn, fromNow } from "@/lib/utils";
import { ChannelBadge, PriorityBadge, QueueBadge, SlaChip, StatusBadge } from "./TicketBadges";
import { Avatar } from "./ui";

/** Tabela densa de chamados (vira lista de cartões no celular). */
export function TicketTable({ items, staff, showQueue = true }: { items: TicketSummary[]; staff: boolean; showQueue?: boolean }) {
  const navigate = useNavigate();
  const open = (t: TicketSummary) => navigate(`/chamados/${t.id}`);

  return (
    <>
      {/* Desktop */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-border bg-surface-2 text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Protocolo</th>
              <th className="px-3 py-2.5 font-medium">Assunto</th>
              {staff && <th className="px-3 py-2.5 font-medium">Solicitante</th>}
              <th className="px-3 py-2.5 font-medium">Prioridade</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              {staff && <th className="px-3 py-2.5 font-medium">Responsável</th>}
              <th className="px-3 py-2.5 font-medium">SLA</th>
              <th className="px-4 py-2.5 text-right font-medium">Atividade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((t) => (
              <tr
                key={t.id}
                onClick={() => open(t)}
                onKeyDown={(e) => e.key === "Enter" && open(t)}
                tabIndex={0}
                className="cursor-pointer transition-colors hover:bg-surface-2 focus:bg-surface-2 focus:outline-none"
              >
                <td className="px-4 py-2.5 align-top">
                  <span className="font-mono text-xs font-semibold text-primary">{t.protocol}</span>
                  <div className="mt-1">
                    <ChannelBadge channel={t.channel} />
                  </div>
                </td>
                <td className="max-w-[420px] px-3 py-2.5 align-top">
                  <p className="truncate font-medium text-fg" title={t.title}>
                    {t.title}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {showQueue && <QueueBadge queue={t.queue} />}
                    {t.category && <span className="text-xs text-muted">{t.category.name}</span>}
                    {t.missingInfo && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-warning">
                        <TriangleExclamationPoint className="size-3.5" /> faltam informações
                      </span>
                    )}
                    {t.counts.comments > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-xs text-subtle">
                        <MessageSquare className="size-3" /> {t.counts.comments}
                      </span>
                    )}
                    {t.counts.attachments > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-xs text-subtle">
                        <Paperclip className="size-3" /> {t.counts.attachments}
                      </span>
                    )}
                  </div>
                </td>
                {staff && (
                  <td className="px-3 py-2.5 align-top">
                    <p className="max-w-44 truncate">{t.requester.name}</p>
                    <p className="max-w-44 truncate text-xs text-muted">{t.department?.name ?? "—"}</p>
                  </td>
                )}
                <td className="px-3 py-2.5 align-top">
                  <PriorityBadge priority={t.priority} />
                </td>
                <td className="px-3 py-2.5 align-top">
                  <StatusBadge status={t.status} />
                </td>
                {staff && (
                  <td className="px-3 py-2.5 align-top">
                    {t.assignee ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Avatar name={t.assignee.name} className="size-6 text-[10px]" />
                        <span className="max-w-32 truncate">{t.assignee.name}</span>
                      </span>
                    ) : (
                      <span className="text-xs text-subtle">Não atribuído</span>
                    )}
                  </td>
                )}
                <td className="px-3 py-2.5 align-top">
                  <SlaChip state={t.firstResponseAt || t.status !== "NEW" ? t.sla.resolution : worst(t)} />
                </td>
                <td className="px-4 py-2.5 text-right align-top text-xs whitespace-nowrap text-muted">
                  <span title={`Aberto ${fromNow(t.createdAt)}`}>{fromNow(t.lastActivityAt)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Celular */}
      <ul className="divide-y divide-border md:hidden">
        {items.map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => open(t)} className="w-full px-4 py-3 text-left hover:bg-surface-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-primary">{t.protocol}</span>
                <StatusBadge status={t.status} />
              </div>
              <p className="mt-1 font-medium">{t.title}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                <QueueBadge queue={t.queue} />
                <PriorityBadge priority={t.priority} />
                {staff && <span>{t.requester.name}</span>}
                <span>{fromNow(t.lastActivityAt)}</span>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Pior estado entre 1ª resposta e solução (para chamados ainda não respondidos). */
function worst(t: TicketSummary) {
  const order = ["breached", "at-risk", "ok", "met", "none"] as const;
  const a = order.indexOf(t.sla.firstResponse);
  const b = order.indexOf(t.sla.resolution);
  return order[Math.min(a, b)] ?? "none";
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return <p className="px-4 py-3 text-xs text-muted">{total} chamado(s)</p>;
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-muted">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} de {total}
      </span>
      <div className="flex gap-1">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          className={cn("rounded border border-border px-2.5 py-1", page <= 1 ? "opacity-40" : "hover:bg-surface-2")}
        >
          Anterior
        </button>
        <button
          type="button"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
          className={cn("rounded border border-border px-2.5 py-1", page >= pages ? "opacity-40" : "hover:bg-surface-2")}
        >
          Próxima
        </button>
      </div>
    </div>
  );
}
