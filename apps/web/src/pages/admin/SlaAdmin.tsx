import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PRIORITY_LABELS, type Priority } from "@selletiva/shared";
import { PriorityBadge } from "@/components/TicketBadges";
import { Button, Card, CardHeader, ErrorState, Input, PageLoader } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import type { SlaConfig } from "@/lib/types";
import { formatDate } from "@/lib/utils";

export function SlaAdmin() {
  const client = useQueryClient();
  const sla = useQuery({ queryKey: ["admin-sla"], queryFn: () => api<SlaConfig>("/api/admin/sla") });
  const [rows, setRows] = useState<SlaConfig["policies"]>([]);
  const [holiday, setHoliday] = useState({ date: "", name: "" });

  useEffect(() => {
    if (sla.data) setRows(sla.data.policies);
  }, [sla.data]);

  const save = useMutation({
    mutationFn: () => api("/api/admin/sla", { method: "PUT", body: { policies: rows } }),
    onSuccess: () => {
      toast.success("SLA salvo. Vale para chamados novos e para mudanças de prioridade.");
      void client.invalidateQueries({ queryKey: ["admin-sla"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const addHoliday = useMutation({
    mutationFn: () => api("/api/admin/holidays", { body: holiday }),
    onSuccess: () => {
      setHoliday({ date: "", name: "" });
      void client.invalidateQueries({ queryKey: ["admin-sla"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const delHoliday = useMutation({
    mutationFn: (date: string) => api(`/api/admin/holidays/${date}`, { method: "DELETE" }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["admin-sla"] }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (sla.isLoading) return <PageLoader />;
  if (sla.error || !sla.data) return <ErrorState error={sla.error} />;

  const setHours = (p: Priority, field: "firstResponseMinutes" | "resolutionMinutes", hours: string) =>
    setRows((rs) => rs.map((r) => (r.priority === p ? { ...r, [field]: Math.max(5, Math.round(Number(hours.replace(",", ".")) * 60) || 0) } : r)));

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader
          title="Prazos de SLA"
          description="Em horas úteis (expediente 08h–18h, seg–sex, sem feriados). 1 dia útil = 10 h."
          actions={
            <Button onClick={() => save.mutate()} loading={save.isPending}>
              Salvar
            </Button>
          }
        />
        <table className="w-full text-[13px]">
          <thead className="border-b border-border bg-surface-2 text-left text-xs text-muted">
            <tr>
              <th className="px-5 py-2.5 font-medium">Prioridade</th>
              <th className="px-3 py-2.5 font-medium">1ª resposta (h)</th>
              <th className="px-5 py-2.5 font-medium">Solução (h)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.priority}>
                <td className="px-5 py-2.5">
                  <PriorityBadge priority={r.priority} />
                </td>
                <td className="px-3 py-2.5">
                  <Input
                    type="number"
                    min={0.1}
                    step={0.5}
                    className="h-8 w-28"
                    value={+(r.firstResponseMinutes / 60).toFixed(2)}
                    onChange={(e) => setHours(r.priority, "firstResponseMinutes", e.target.value)}
                    aria-label={`1ª resposta para ${PRIORITY_LABELS[r.priority]}`}
                  />
                </td>
                <td className="px-5 py-2.5">
                  <Input
                    type="number"
                    min={0.1}
                    step={0.5}
                    className="h-8 w-28"
                    value={+(r.resolutionMinutes / 60).toFixed(2)}
                    onChange={(e) => setHours(r.priority, "resolutionMinutes", e.target.value)}
                    aria-label={`Solução para ${PRIORITY_LABELS[r.priority]}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <CardHeader title="Feriados" description="Não contam no prazo de SLA. Inclua os municipais e estaduais." />
        <form
          className="flex flex-wrap gap-2 border-b border-border px-5 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (holiday.date && holiday.name.trim().length >= 2) addHoliday.mutate();
          }}
        >
          <Input type="date" className="h-8 w-40" value={holiday.date} onChange={(e) => setHoliday((h) => ({ ...h, date: e.target.value }))} aria-label="Data" />
          <Input className="h-8 flex-1" placeholder="Nome do feriado" value={holiday.name} onChange={(e) => setHoliday((h) => ({ ...h, name: e.target.value }))} aria-label="Nome" />
          <Button type="submit" size="sm" loading={addHoliday.isPending}>
            <Plus className="size-4" /> Adicionar
          </Button>
        </form>
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {sla.data.holidays.map((h) => (
            <li key={h.date} className="flex items-center justify-between gap-3 px-5 py-2 text-[13px]">
              <span>
                <span className="font-mono text-xs text-muted">{formatDate(`${h.date}T12:00:00`)}</span> · {h.name}
              </span>
              <button type="button" onClick={() => delHoliday.mutate(h.date)} className="rounded p-1 text-subtle hover:bg-danger-soft hover:text-danger" aria-label={`Remover ${h.name}`}>
                <Trash className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
