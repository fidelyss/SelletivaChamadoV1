import { Link } from "react-router";
import { EmptyState } from "@/components/ui";

export function NotFoundPage() {
  return (
    <EmptyState
      title="Página não encontrada"
      description="O endereço pode ter mudado ou você não tem acesso a esta área."
      action={
        <Link to="/" className="text-sm font-medium text-primary underline">
          Voltar ao início
        </Link>
      }
    />
  );
}
