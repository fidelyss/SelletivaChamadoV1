import { createBrowserRouter, Navigate } from "react-router";
import { PageLoader } from "@/components/ui";
import { AppLayout } from "@/layouts/AppLayout";
import { homePathFor, RequireAuth, useAuth } from "@/lib/auth";
import { LoginPage } from "@/pages/LoginPage";
import { MyTicketsPage } from "@/pages/MyTicketsPage";
import { NewTicketPage } from "@/pages/NewTicketPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { PanelPage } from "@/pages/PanelPage";
import { TicketDetailPage } from "@/pages/TicketDetailPage";

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  return <Navigate to={homePathFor(user)} replace />;
}

// Dashboard (Recharts) e Admin carregam sob demanda para o portal abrir rápido
export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <HomeRedirect /> },
          { path: "novo", element: <NewTicketPage /> },
          { path: "meus", element: <MyTicketsPage /> },
          { path: "chamados/:id", element: <TicketDetailPage /> },
          {
            element: <RequireAuth level="staff" />,
            children: [
              { path: "painel", element: <PanelPage /> },
              {
                path: "dashboard",
                lazy: async () => ({ Component: (await import("@/pages/DashboardPage")).DashboardPage }),
              },
            ],
          },
          {
            element: <RequireAuth level="admin" />,
            children: [
              {
                path: "admin",
                lazy: async () => ({ Component: (await import("@/pages/admin/AdminPage")).AdminPage }),
              },
            ],
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
