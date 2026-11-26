import { useSearchParams } from "react-router";
import { PageHeader, Tabs } from "@/components/ui";
import { EmailAdmin } from "./EmailAdmin";
import { DepartmentsAdmin, UsersAdmin } from "./PeopleAdmin";
import { QueuesAdmin } from "./QueuesAdmin";
import { SlaAdmin } from "./SlaAdmin";

const SECTIONS = [
  { id: "filas", label: "Filas e tags", element: <QueuesAdmin /> },
  { id: "departamentos", label: "Departamentos", element: <DepartmentsAdmin /> },
  { id: "usuarios", label: "Usuários", element: <UsersAdmin /> },
  { id: "sla", label: "SLA e feriados", element: <SlaAdmin /> },
  { id: "email", label: "E-mail", element: <EmailAdmin /> },
];

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const current = SECTIONS.find((s) => s.id === params.get("aba")) ?? SECTIONS[0]!;
  return (
    <div>
      <PageHeader title="Administração" description="Configure as abas, tags, pessoas, prazos e a integração de e-mail." />
      <Tabs className="mb-5" items={SECTIONS} value={current.id} onChange={(id) => setParams({ aba: id }, { replace: true })} />
      {current.element}
    </div>
  );
}
