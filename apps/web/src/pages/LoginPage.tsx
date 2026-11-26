import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useSearchParams } from "react-router";
import { ROLE_LABELS } from "@selletiva/shared";
import { BrandLogo } from "@/components/BrandLogo";
import { Avatar, Button, Field, Input, PageLoader } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { homePathFor, useAuth } from "@/lib/auth";
import { qk, useAuthConfig } from "@/lib/queries";
import type { DevUser } from "@/lib/types";

function MicrosoftMark() {
  return (
    <svg viewBox="0 0 21 21" className="size-[18px]" aria-hidden>
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

export function LoginPage() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const config = useAuthConfig();
  const client = useQueryClient();
  const [showLocal, setShowLocal] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(params.get("erro"));
  const [busy, setBusy] = useState<string | null>(null);
  const returnTo = params.get("returnTo") ?? "";

  const devUsers = useQuery({
    queryKey: ["dev-users"],
    queryFn: () => api<DevUser[]>("/api/auth/dev-users"),
    enabled: !!config.data?.devLogin,
  });

  if (loading || config.isLoading) return <PageLoader />;
  if (user) return <Navigate to={returnTo.startsWith("/") ? returnTo : homePathFor(user)} replace />;

  const afterLogin = async () => {
    await client.invalidateQueries({ queryKey: qk.me });
    const me = await client.fetchQuery({ queryKey: qk.me, queryFn: () => api("/api/auth/me") });
    window.location.assign(returnTo.startsWith("/") ? returnTo : homePathFor(me as never));
  };

  const loginLocal = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("local");
    setError(null);
    try {
      await api("/api/auth/local", { body: { email, password } });
      await afterLogin();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const loginDev = async (id: string) => {
    setBusy(id);
    try {
      await api("/api/auth/dev-login", { body: { userId: id } });
      await afterLogin();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-sidebar p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <BrandLogo variant="dark" />
        <div className="max-w-md">
          <h1 className="text-3xl leading-tight font-semibold">Central de chamados da TI Selletiva</h1>
          <p className="mt-3 text-[15px] text-sidebar-muted">
            Abra, acompanhe e converse com a equipe de TI em um só lugar — pelo portal ou pelo e-mail, do jeito que você já está acostumado.
          </p>
          <ul className="mt-8 space-y-3 text-[15px]">
            {[
              "Use [SMART], [RELATORIO] ou [AUTOMACAO] no assunto do e-mail",
              "Anexe prints e evidências direto na abertura",
              "Acompanhe o status e receba retorno por e-mail",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2.5">
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-accent" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-sidebar-muted">© {new Date().getFullYear()} Selletiva · Equipe de TI</p>
        <div className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-accent/10" aria-hidden />
      </section>

      <section className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <BrandLogo />
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">Entrar</h2>
          <p className="mt-1 text-sm text-muted">Use sua conta corporativa (a mesma do Outlook).</p>

          {error && (
            <div role="alert" className="mt-5 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </div>
          )}

          <div className="mt-6 space-y-3">
            {config.data?.microsoft ? (
              <Button
                size="lg"
                variant="outline"
                className="w-full"
                loading={busy === "ms"}
                onClick={() => {
                  setBusy("ms");
                  window.location.assign(`/api/auth/microsoft${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`);
                }}
              >
                <MicrosoftMark /> Entrar com Microsoft
              </Button>
            ) : (
              <div className="rounded-md border border-border bg-surface-2 px-3 py-2.5 text-[13px] text-muted">
                <ShieldCheck className="mr-1 inline size-4 text-primary" />
                O login com Microsoft será habilitado quando o App Registration do Entra ID for configurado.
              </div>
            )}

            {!showLocal ? (
              <button type="button" onClick={() => setShowLocal(true)} className="w-full text-center text-[13px] text-muted underline-offset-2 hover:underline">
                Acesso de emergência (administrador)
              </button>
            ) : (
              <form onSubmit={loginLocal} className="space-y-3 rounded-lg border border-border bg-surface p-4">
                <Field label="E-mail" required htmlFor="email">
                  <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </Field>
                <Field label="Senha" required htmlFor="password">
                  <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                </Field>
                <Button type="submit" className="w-full" loading={busy === "local"}>
                  <KeyRound className="size-4" /> Entrar
                </Button>
              </form>
            )}
          </div>

          {config.data?.devLogin && (
            <div className="mt-8">
              <p className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-warning uppercase">
                <Mail className="size-3.5" /> Ambiente de desenvolvimento
              </p>
              <p className="mb-3 text-[13px] text-muted">Entre como um usuário de teste com um clique:</p>
              <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface">
                {(devUsers.data ?? []).map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => void loginDev(u.id)}
                      disabled={!!busy}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2 disabled:opacity-60"
                    >
                      <Avatar name={u.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{u.name}</span>
                        <span className="block truncate text-xs text-muted">
                          {ROLE_LABELS[u.role]} · {u.department?.name ?? "sem departamento"}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
