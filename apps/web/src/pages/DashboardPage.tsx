import {
  CalendarDays,
  CircleCheck,
  Clock,
  Download,
  Hourglass,
  Inbox,
  Star,
  Table2,
  Timer,
  TriangleExclamationPoint,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TicketTable } from "@/components/TicketTable";
import { Button, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, PageLoader } from "@/components/ui";
import { buildUrl } from "@/lib/api";
import { useDashboard } from "@/lib/queries";
import { cn, formatBusinessMinutes } from "@/lib/utils";

/* ----------------------- Cores dos gráficos (tokens) ----------------------- */

const TOKENS = ["--chart-1", "--chart-2", "--chart-3", "--chart-grid", "--text-muted", "--text", "--surface", "--border"] as const;
type ChartColors = Record<(typeof TOKENS)[number], string>;

function readColors(): ChartColors {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(TOKENS.map((t) => [t, style.getPropertyValue(t).trim()])) as ChartColors;
}

/** Lê os tokens de theme.css e acompanha a troca de tema (claro/escuro). */
function useChartColors(): ChartColors {
  const [colors, setColors] = useState(readColors);
  useEffect(() => {
    const update = () => setColors(readColors());
    const obs = new MutationObserver(update);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", update);
    return () => {
      obs.disconnect();
      mq.removeEventListener("change", update);
    };
  }, []);
  return colors;
}

/* ------------------------------ Período ------------------------------ */

const iso = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86400_000));
const PRESETS = [
  { id: "7", label: "7 dias", from: () => daysAgo(6) },
  { id: "30", label: "30 dias", from: () => daysAgo(29) },
  { id: "90", label: "90 dias", from: () => daysAgo(89) },
  { id: "mes", label: "Este mês", from: () => iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1)) },
];

/* ------------------------------ Peças ------------------------------ */

function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon: LucideIcon;
  tone?: "neutral" | "danger" | "warning" | "success";
}) {
  const toneClass = {
    neutral: "bg-primary-soft text-primary",
    danger: "bg-danger-soft text-danger",
    warning: "bg-warning-soft text-warning",
    success: "bg-success-soft text-success",
  }[tone];
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] text-muted">{label}</p>
        <span className={cn("rounded-md p-1.5", toneClass)}>
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

/** Cartão de gráfico com alternância para tabela (acessibilidade / leitura exata). */
function ChartCard({
  title,
  description,
  empty,
  chart,
  table,
  className,
}: {
  title: string;
  description?: string;
  empty: boolean;
  chart: ReactNode;
  table: { head: string[]; rows: (string | number)[][] };
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className={className}>
      <CardHeader
        title={title}
        description={description}
        actions={
          !empty && (
            <button
              type="button"
              onClick={() => setAsTable((t) => !t)}
              className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg"
              aria-pressed={asTable}
            >
              <Table2 className="size-3.5" /> {asTable ? "Ver gráfico" : "Ver tabela"}
            </button>
          )
        }
      />
      <div className="p-4">
        {empty ? (
          <p className="py-10 text-center text-sm text-muted">Sem dados no período.</p>
        ) : asTable ? (
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-xs text-muted">
                <tr>
                  {table.head.map((h, i) => (
                    <th key={h} className={cn("py-1.5 font-medium", i > 0 && "text-right")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j} className={cn("py-1.5", j > 0 && "text-right tabular-nums")}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          chart
        )}
      </div>
    </Card>
  );
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { name?: string; value?: number; color?: string; payload?: Record<string, unknown> }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-fg">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-muted">
          <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
          {p.name}: <span className="font-semibold text-fg tabular-nums">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

function HBar({
  data,
  dataKey,
  name,
  color,
  colorOf,
  colors,
}: {
  data: { name: string; [k: string]: string | number }[];
  dataKey: string;
  name: string;
  color?: string;
  colorOf?: (row: { name: string; [k: string]: string | number }) => string;
  colors: ChartColors;
}) {
  const height = Math.max(160, data.length * 34 + 24);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ left: 4, right: 28, top: 4, bottom: 4 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke={colors["--chart-grid"]} />
        <XAxis type="number" allowDecimals={false} tick={{ fill: colors["--text-muted"], fontSize: 12 }} axisLine={false} tickLine={false} />
        <YAxis
          type="category"
          dataKey="name"
          width={150}
          tick={{ fill: colors["--text"], fontSize: 12 }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)}
        />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: colors["--chart-grid"], opacity: 0.6 }} />
        <Bar dataKey={dataKey} name={name} fill={color} radius={[0, 4, 4, 0]} maxBarSize={18}
          label={{ position: "right", fill: colors["--text-muted"], fontSize: 11 }}
        >
          {colorOf && data.map((row) => <Cell key={row.name} fill={colorOf(row)} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ------------------------------ Página ------------------------------ */

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function DashboardPage() {
  const [preset, setPreset] = useState("30");
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(iso(new Date()));
  const dash = useDashboard({ from, to });
  const colors = useChartColors();

  const monthly = useMemo(
    () =>
      (dash.data?.monthly ?? []).map((m) => {
        const [y, mo] = m.month.split("-");
        return { ...m, name: `${MONTHS[Number(mo) - 1]}/${y?.slice(2)}` };
      }),
    [dash.data],
  );

  if (dash.isLoading) return <PageLoader label="Calculando indicadores…" />;
  if (dash.error || !dash.data) return <ErrorState error={dash.error} onRetry={() => void dash.refetch()} />;
  const d = dash.data;
  const k = d.kpis;

  const queueColor = new Map(d.byQueue.map((q) => [q.name, q.color]));

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Indicadores dos chamados da TI — os mesmos dados ficam disponíveis no Power BI (views bi.*)."
        actions={
          <a href={buildUrl("/api/reports/export.csv", { from, to })} download>
            <Button variant="outline">
              <Download className="size-4" /> Exportar CSV
            </Button>
          </a>
        }
      />

      {/* Filtros: uma linha acima dos gráficos */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-border-strong bg-surface p-0.5" role="group" aria-label="Período">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPreset(p.id);
                setFrom(p.from());
                setTo(iso(new Date()));
              }}
              className={cn("rounded px-3 py-1 text-[13px]", preset === p.id ? "bg-primary text-primary-fg" : "text-muted hover:text-fg")}
              aria-pressed={preset === p.id}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <CalendarDays className="size-4" />
          <Input type="date" className="h-8 w-40" value={from} max={to} onChange={(e) => (setFrom(e.target.value), setPreset(""))} aria-label="De" />
          até
          <Input type="date" className="h-8 w-40" value={to} min={from} onChange={(e) => (setTo(e.target.value), setPreset(""))} aria-label="Até" />
        </div>
        {dash.isFetching && <span className="text-xs text-subtle">atualizando…</span>}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Em aberto agora" value={k.open} sub={`${k.inProgress} em atendimento · ${k.waiting} aguardando`} icon={Inbox} />
        <StatTile label="Novos não iniciados" value={k.new} sub="Ninguém começou ainda" icon={Hourglass} tone={k.new ? "warning" : "neutral"} />
        <StatTile
          label="Urgentes/importantes parados"
          value={k.importantStalled}
          sub="Novos ou sem atividade há 2 dias"
          icon={TriangleExclamationPoint}
          tone={k.importantStalled ? "danger" : "success"}
        />
        <StatTile label="SLA estourado (abertos)" value={k.breachedOpen} sub="Prazo de solução vencido" icon={Clock} tone={k.breachedOpen ? "danger" : "success"} />
        <StatTile label="Abertos no período" value={k.createdInPeriod} icon={Inbox} />
        <StatTile label="Resolvidos no período" value={k.resolvedInPeriod} icon={CircleCheck} tone="success" />
        <StatTile
          label="Tempo médio"
          value={formatBusinessMinutes(k.avgResolutionMinutes)}
          sub={`1ª resposta: ${formatBusinessMinutes(k.avgFirstResponseMinutes)} (horas úteis)`}
          icon={Timer}
        />
        <StatTile
          label="SLA cumprido"
          value={k.slaMetRate == null ? "—" : `${k.slaMetRate}%`}
          sub={k.satisfactionAvg == null ? "Sem avaliações" : `Satisfação ${k.satisfactionAvg.toFixed(1)} ★ (${k.satisfactionCount})`}
          icon={Star}
          tone={k.slaMetRate != null && k.slaMetRate < 80 ? "warning" : "success"}
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <ChartCard
          className="lg:col-span-2"
          title="Chamados por mês"
          description="Abertos x resolvidos nos últimos 12 meses"
          empty={!monthly.some((m) => m.created || m.resolved)}
          table={{ head: ["Mês", "Abertos", "Resolvidos"], rows: monthly.map((m) => [m.name, m.created, m.resolved]) }}
          chart={
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={monthly} margin={{ left: -12, right: 12, top: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={colors["--chart-grid"]} />
                <XAxis dataKey="name" tick={{ fill: colors["--text-muted"], fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: colors["--text-muted"], fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: colors["--border"] }} />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={(value: string) => <span style={{ color: colors["--text-muted"] }}>{value}</span>} />
                <Line type="monotone" dataKey="created" name="Abertos" stroke={colors["--chart-1"]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: colors["--surface"] }} activeDot={{ r: 5 }} />
                <Line type="monotone" dataKey="resolved" name="Resolvidos" stroke={colors["--chart-2"]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: colors["--surface"] }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          }
        />

        <ChartCard
          title="Por fila"
          description="Abertos no período"
          empty={!d.byQueue.some((q) => q.created)}
          table={{ head: ["Fila", "Abertos no período", "Em aberto agora"], rows: d.byQueue.map((q) => [q.name, q.created, q.open]) }}
          chart={
            <HBar
              data={d.byQueue.map((q) => ({ name: q.name, created: q.created }))}
              dataKey="created"
              name="Abertos"
              colorOf={(row) => queueColor.get(row.name) ?? colors["--chart-1"]}
              colors={colors}
            />
          }
        />

        <ChartCard
          title="Por departamento"
          description="Quem mais abre chamados no período"
          empty={!d.byDepartment.length}
          table={{ head: ["Departamento", "Chamados"], rows: d.byDepartment.map((r) => [r.name, r.count]) }}
          chart={<HBar data={d.byDepartment} dataKey="count" name="Chamados" color={colors["--chart-1"]} colors={colors} />}
        />

        <ChartCard
          title="Problemas mais frequentes"
          description="Por categoria, no período"
          empty={!d.byCategory.length}
          table={{ head: ["Categoria", "Chamados"], rows: d.byCategory.map((r) => [r.name, r.count]) }}
          chart={<HBar data={d.byCategory} dataKey="count" name="Chamados" color={colors["--chart-1"]} colors={colors} />}
        />

        <ChartCard
          title="Por técnico"
          description="Resolvidos no período x em aberto agora"
          empty={!d.byAssignee.length}
          table={{ head: ["Técnico", "Resolvidos", "Em aberto"], rows: d.byAssignee.map((r) => [r.name, r.resolved, r.open]) }}
          chart={
            <ResponsiveContainer width="100%" height={Math.max(180, d.byAssignee.length * 52 + 40)}>
              <BarChart data={d.byAssignee} layout="vertical" margin={{ left: 4, right: 28, top: 4, bottom: 4 }} barGap={2} barCategoryGap={10}>
                <CartesianGrid horizontal={false} stroke={colors["--chart-grid"]} />
                <XAxis type="number" allowDecimals={false} tick={{ fill: colors["--text-muted"], fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={140} tick={{ fill: colors["--text"], fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: colors["--chart-grid"], opacity: 0.6 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} formatter={(value: string) => <span style={{ color: colors["--text-muted"] }}>{value}</span>} />
                <Bar dataKey="resolved" name="Resolvidos" fill={colors["--chart-1"]} radius={[0, 4, 4, 0]} maxBarSize={14} />
                <Bar dataKey="open" name="Em aberto" fill={colors["--chart-2"]} radius={[0, 4, 4, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          }
        />
      </div>

      <Card className="mt-5">
        <CardHeader
          title="Urgentes e importantes parados"
          description="Novos ou sem atividade há mais de 2 dias — priorize ou redistribua"
          actions={d.byChannel.length ? <span className="text-xs text-muted">{d.byChannel.map((c) => `${c.name}: ${c.count}`).join(" · ")}</span> : undefined}
        />
        {d.stalled.length ? (
          <TicketTable items={d.stalled} staff />
        ) : (
          <EmptyState icon={<CircleCheck className="size-6" />} title="Nada parado" description="Nenhum chamado urgente ou importante está parado." />
        )}
      </Card>
    </div>
  );
}
