import {
  Gauge,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sun,
  Ticket,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { ROLE_LABELS } from "@selletiva/shared";
import { BrandLogo } from "@/components/BrandLogo";
import { Avatar, Button } from "@/components/ui";
import { useAuth, useLogout } from "@/lib/auth";
import { useCounts } from "@/lib/queries";
import { useRealtime } from "@/lib/realtime";
import { useTheme } from "@/lib/theme";
import { cn, storageGet, storageSet } from "@/lib/utils";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

export function AppLayout() {
  const { user, isStaff, isAdmin } = useAuth();
  const logout = useLogout();
  const theme = useTheme();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => storageGet("sidebar-collapsed") === "1");
  const [mobileOpen, setMobileOpen] = useState(false);
  const counts = useCounts(isStaff);
  useRealtime(user, isStaff);

  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(() => storageSet("sidebar-collapsed", collapsed ? "1" : "0"), [collapsed]);

  if (!user) return null;

  const nav: NavItem[] = [
    { to: "/novo", label: "Abrir chamado", icon: Plus },
    { to: "/meus", label: "Meus chamados", icon: Ticket },
    ...(isStaff
      ? [
          { to: "/painel", label: "Painel da TI", icon: ListTodo, badge: counts.data?.open },
          { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        ]
      : []),
    ...(isAdmin ? [{ to: "/admin", label: "Administração", icon: Settings }] : []),
  ];

  const sidebar = (mobile: boolean) => (
    <aside
      className={cn(
        "flex h-full flex-col bg-sidebar text-sidebar-fg",
        mobile ? "w-72" : collapsed ? "w-[68px]" : "w-60",
        "transition-[width] duration-200",
      )}
    >
      <div className={cn("flex h-14 items-center border-b border-white/10", collapsed && !mobile ? "justify-center px-2" : "justify-between px-4")}>
        {collapsed && !mobile ? (
          <span className="flex size-8 items-center justify-center rounded-md bg-accent text-sm font-bold text-accent-fg">S</span>
        ) : (
          <BrandLogo variant="dark" />
        )}
        {mobile && (
          <button type="button" onClick={() => setMobileOpen(false)} className="rounded p-1 text-sidebar-muted hover:text-white" aria-label="Fechar menu">
            <X className="size-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-2" aria-label="Menu principal">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={collapsed && !mobile ? item.label : undefined}
            className={({ isActive }) =>
              cn(
                "group flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive ? "bg-sidebar-active text-white" : "text-sidebar-muted hover:bg-sidebar-hover hover:text-white",
                collapsed && !mobile && "justify-center px-0",
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className={cn("relative", isActive && "text-accent")}>
                  <item.icon className="size-[18px]" aria-hidden />
                </span>
                {(!collapsed || mobile) && <span className="flex-1 truncate">{item.label}</span>}
                {(!collapsed || mobile) && item.badge ? (
                  <span className="rounded-full bg-accent px-1.5 text-[11px] leading-5 font-semibold text-accent-fg">{item.badge}</span>
                ) : null}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-white/10 p-2">
        {!mobile && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className={cn(
              "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-muted hover:bg-sidebar-hover hover:text-white",
              collapsed && "justify-center px-0",
            )}
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
            {!collapsed && "Recolher"}
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <div className="flex h-full">
      <div className="hidden h-full shrink-0 lg:block">{sidebar(false)}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/45" onClick={() => setMobileOpen(false)} aria-hidden />
          <div className="relative h-full">{sidebar(true)}</div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
          <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="size-5" />
          </button>
          <div className="lg:hidden">
            <BrandLogo showProduct={false} />
          </div>
          <div className="flex-1" />
          {isStaff && counts.data && (
            <div className="hidden items-center gap-3 text-xs text-muted md:flex">
              <span className="inline-flex items-center gap-1">
                <Gauge className="size-3.5" /> {counts.data.open} abertos
              </span>
              {counts.data.slaRisk > 0 && <span className="font-medium text-danger">{counts.data.slaRisk} com SLA em risco</span>}
            </div>
          )}
          <Button variant="ghost" size="icon" onClick={theme.toggle} aria-label={theme.isDark ? "Usar tema claro" : "Usar tema escuro"}>
            {theme.isDark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
          </Button>
          <div className="flex items-center gap-2.5 border-l border-border pl-3">
            <Avatar name={user.name} />
            <div className="hidden leading-tight sm:block">
              <p className="max-w-44 truncate text-[13px] font-medium">{user.name}</p>
              <p className="text-[11px] text-muted">
                {ROLE_LABELS[user.role]}
                {user.departmentName ? ` · ${user.departmentName}` : ""}
              </p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => void logout()} aria-label="Sair" title="Sair">
              <LogOut className="size-[18px]" />
            </Button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-5 sm:px-6 sm:py-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
