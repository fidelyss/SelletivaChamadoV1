import { useQueryClient } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router";
import { STAFF_ROLES, type Role } from "@selletiva/shared";
import { PageLoader } from "@/components/ui";
import { api } from "./api";
import { useMe } from "./queries";
import type { Me } from "./types";

export const isStaffRole = (role?: Role | null) => !!role && STAFF_ROLES.includes(role);

export function useAuth() {
  const me = useMe();
  const user = me.data ?? null;
  return {
    user,
    loading: me.isLoading,
    isStaff: isStaffRole(user?.role),
    isAdmin: user?.role === "ADMIN",
    isManager: user?.role === "ADMIN" || user?.role === "MANAGER",
  };
}

export function useLogout() {
  const client = useQueryClient();
  return async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    client.clear();
    window.location.assign("/login");
  };
}

/** Protege rotas: exige login e, opcionalmente, um nível de acesso. */
export function RequireAuth({ level = "user" }: { level?: "user" | "staff" | "admin" }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (!user) {
    const returnTo = location.pathname + location.search;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }
  if (level === "staff" && !isStaffRole(user.role)) return <Navigate to="/" replace />;
  if (level === "admin" && user.role !== "ADMIN") return <Navigate to="/" replace />;
  return <Outlet />;
}

export function homePathFor(user: Me | null): string {
  if (!user) return "/login";
  return isStaffRole(user.role) ? "/painel" : "/novo";
}
