import { Plus, Search, Ticket } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Pagination, TicketTable } from "@/components/TicketTable";
import { Button, Card, EmptyState, ErrorState, Input, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { useTickets } from "@/lib/queries";

export function MyTicketsPage() {
  const [view, setView] = useState<"open" | "closed">("open");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  // "Meus chamados" = os que o usuário abriu como solicitante (vale também para a equipe de TI)
  const tickets = useTickets({ view, requester: "me", q: q || undefined, page, pageSize: 25 });
  const items = tickets.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Meus chamados"
        description="Acompanhe o andamento e converse com a TI."
        actions={
          <Link to="/novo">
            <Button>
              <Plus className="size-4" /> Abrir chamado
            </Button>
          </Link>
        }
      />
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-2">
          <Tabs
            className="border-b-0"
            value={view}
            onChange={(v) => {
              setView(v as "open" | "closed");
              setPage(1);
            }}
            items={[
              { id: "open", label: "Em andamento" },
              { id: "closed", label: "Encerrados" },
            ]}
          />
          <div className="relative mb-2 w-full sm:w-72">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-subtle" />
            <Input
              className="pl-8"
              placeholder="Buscar por protocolo ou assunto"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
        <div className="border-t border-border">
          {tickets.isLoading ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : tickets.error ? (
            <div className="p-4">
              <ErrorState error={tickets.error} onRetry={() => void tickets.refetch()} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Ticket className="size-6" />}
              title={view === "open" ? "Nenhum chamado em andamento" : "Nenhum chamado encerrado"}
              description="Quando você abrir um chamado (pelo portal ou por e-mail), ele aparece aqui."
              action={
                <Link to="/novo">
                  <Button variant="secondary">Abrir chamado</Button>
                </Link>
              }
            />
          ) : (
            <>
              <TicketTable items={items} staff={false} />
              {tickets.data && (
                <Pagination page={page} pageSize={tickets.data.pageSize} total={tickets.data.total} onChange={setPage} />
              )}
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
