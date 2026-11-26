import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ROLE_LABELS, ROLES, type Role } from "@selletiva/shared";
import { Avatar, Button, Card, CardHeader, ErrorState, Input, PageLoader, Select, Switch } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { qk } from "@/lib/queries";
import type { AdminDepartment, AdminUser } from "@/lib/types";
import { cn, formatDateTime } from "@/lib/utils";

export function DepartmentsAdmin() {
  const client = useQueryClient();
  const deps = useQuery({ queryKey: ["admin-departments"], queryFn: () => api<AdminDepartment[]>("/api/admin/departments") });
  const [name, setName] = useState("");
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["admin-departments"] });
    void client.invalidateQueries({ queryKey: qk.departments });
  };
  const create = useMutation({
    mutationFn: () => api("/api/admin/departments", { body: { name } }),
    onSuccess: () => {
      setName("");
      refresh();
      toast.success("Departamento criado");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const update = useMutation({
    mutationFn: (d: { id: string; name: string; active: boolean }) => api(`/api/admin/departments/${d.id}`, { method: "PUT", body: { name: d.name, active: d.active } }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (deps.isLoading) return <PageLoader />;
  if (deps.error) return <ErrorState error={deps.error} />;
  return (
    <Card>
      <CardHeader
        title="Departamentos"
        description="Usados no formulário e nos relatórios. Departamentos do Entra ID são criados automaticamente no primeiro login."
      />
      <form
        className="flex gap-2 border-b border-border px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length >= 2) create.mutate();
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Novo departamento" aria-label="Novo departamento" className="max-w-sm" />
        <Button type="submit" loading={create.isPending}>
          <Plus className="size-4" /> Adicionar
        </Button>
      </form>
      <ul className="divide-y divide-border">
        {deps.data?.map((d) => (
          <li key={d.id} className={cn("flex flex-wrap items-center gap-4 px-5 py-2.5", !d.active && "opacity-60")}>
            <Input
              defaultValue={d.name}
              className="h-8 max-w-xs"
              aria-label={`Nome de ${d.name}`}
              onBlur={(e) => e.target.value.trim() !== d.name && e.target.value.trim().length >= 2 && update.mutate({ id: d.id, name: e.target.value.trim(), active: d.active })}
            />
            <span className="flex-1 text-xs text-muted">
              {d._count.users} usuários · {d._count.tickets} chamados
            </span>
            <Switch checked={d.active} onChange={(v) => update.mutate({ id: d.id, name: d.name, active: v })} label="Ativo" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function UsersAdmin() {
  const client = useQueryClient();
  const { user: me } = useAuth();
  const [q, setQ] = useState("");
  const users = useQuery({ queryKey: ["admin-users", q], queryFn: () => api<AdminUser[]>("/api/admin/users", { query: { q } }) });
  const deps = useQuery({ queryKey: qk.departments, queryFn: () => api<{ id: string; name: string }[]>("/api/departments") });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; role?: Role; departmentId?: string | null; active?: boolean }) =>
      api(`/api/admin/users/${id}`, { method: "PUT", body }),
    onSuccess: () => {
      toast.success("Usuário atualizado");
      void client.invalidateQueries({ queryKey: ["admin-users"] });
      void client.invalidateQueries({ queryKey: qk.staff });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Card>
      <CardHeader
        title="Usuários"
        description="Todos entram como Solicitante no primeiro acesso (Microsoft ou e-mail). Promova aqui a equipe de TI."
        actions={
          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-subtle" />
            <Input className="pl-8" placeholder="Buscar nome ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        }
      />
      {users.isLoading ? (
        <PageLoader />
      ) : users.error ? (
        <div className="p-4">
          <ErrorState error={users.error} />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-border bg-surface-2 text-left text-xs text-muted">
              <tr>
                <th className="px-5 py-2.5 font-medium">Usuário</th>
                <th className="px-3 py-2.5 font-medium">Departamento</th>
                <th className="px-3 py-2.5 font-medium">Papel</th>
                <th className="px-3 py-2.5 font-medium">Chamados</th>
                <th className="px-3 py-2.5 font-medium">Último acesso</th>
                <th className="px-5 py-2.5 font-medium">Ativo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.data?.map((u) => (
                <tr key={u.id} className={cn(!u.active && "opacity-60")}>
                  <td className="px-5 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={u.name} />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{u.name}</p>
                        <p className="truncate text-xs text-muted">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Select
                      className="h-8 w-44"
                      value={u.department?.id ?? ""}
                      onChange={(e) => update.mutate({ id: u.id, departmentId: e.target.value || null })}
                      aria-label={`Departamento de ${u.name}`}
                    >
                      <option value="">—</option>
                      {deps.data?.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-3 py-2.5">
                    <Select
                      className="h-8 w-36"
                      value={u.role}
                      onChange={(e) => update.mutate({ id: u.id, role: e.target.value as Role })}
                      aria-label={`Papel de ${u.name}`}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted">
                    {u._count.requested} abertos · {u._count.assigned} atendidos
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted">{formatDateTime(u.lastLoginAt)}</td>
                  <td className="px-5 py-2.5">
                    <Switch
                      checked={u.active}
                      disabled={u.id === me?.id}
                      onChange={(v) => update.mutate({ id: u.id, active: v })}
                      label={<span className="sr-only">Ativo</span>}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
