import { keepPreviousData, QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TicketView, UpdateTicketInput } from "@selletiva/shared";
import { api, ApiError } from "./api";
import type {
  AuthConfig,
  Dashboard,
  Department,
  Me,
  Meta,
  Queue,
  StaffUser,
  TicketCounts,
  TicketDetail,
  TicketList,
  UploadedFile,
} from "./types";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

export const qk = {
  me: ["me"] as const,
  authConfig: ["auth-config"] as const,
  meta: ["meta"] as const,
  queues: ["queues"] as const,
  departments: ["departments"] as const,
  staff: ["staff"] as const,
  tickets: (params?: object) => (params ? (["tickets", params] as const) : (["tickets"] as const)),
  counts: ["counts"] as const,
  ticket: (id: string) => ["ticket", id] as const,
  dashboard: (params: object) => ["dashboard", params] as const,
};

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: async () => {
      try {
        return await api<Me>("/api/auth/me");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export const useAuthConfig = () =>
  useQuery({ queryKey: qk.authConfig, queryFn: () => api<AuthConfig>("/api/auth/config"), staleTime: Infinity });

export const useMeta = () => useQuery({ queryKey: qk.meta, queryFn: () => api<Meta>("/api/meta"), staleTime: 5 * 60_000 });

export const useQueues = () =>
  useQuery({ queryKey: qk.queues, queryFn: () => api<Queue[]>("/api/queues"), staleTime: 60_000 });

export const useDepartments = () =>
  useQuery({ queryKey: qk.departments, queryFn: () => api<Department[]>("/api/departments"), staleTime: 5 * 60_000 });

export const useStaff = (enabled = true) =>
  useQuery({ queryKey: qk.staff, queryFn: () => api<StaffUser[]>("/api/staff"), staleTime: 5 * 60_000, enabled });

export interface TicketListParams {
  view: TicketView;
  queueId?: string;
  status?: string;
  priority?: string;
  departmentId?: string;
  assigneeId?: string;
  /** "me" = só os chamados abertos pelo usuário logado */
  requester?: "me";
  q?: string;
  page?: number;
  pageSize?: number;
}

export const useTickets = (params: TicketListParams) =>
  useQuery({
    queryKey: qk.tickets(params),
    queryFn: () => api<TicketList>("/api/tickets", { query: { ...params } }),
    placeholderData: keepPreviousData,
  });

export const useCounts = (enabled = true) =>
  useQuery({ queryKey: qk.counts, queryFn: () => api<TicketCounts>("/api/tickets/counts"), enabled });

export const useTicket = (id: string | undefined) =>
  useQuery({
    queryKey: qk.ticket(id ?? ""),
    queryFn: () => api<TicketDetail>(`/api/tickets/${id}`),
    enabled: Boolean(id),
  });

export const useDashboard = (params: { from?: string; to?: string }) =>
  useQuery({
    queryKey: qk.dashboard(params),
    queryFn: () => api<Dashboard>("/api/reports/dashboard", { query: params }),
    placeholderData: keepPreviousData,
  });

export function invalidateTickets(client = queryClient, ticketId?: string) {
  void client.invalidateQueries({ queryKey: ["tickets"] });
  void client.invalidateQueries({ queryKey: qk.counts });
  void client.invalidateQueries({ queryKey: ["dashboard"] });
  if (ticketId) void client.invalidateQueries({ queryKey: qk.ticket(ticketId) });
}

export function useUpdateTicket(ticketId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: UpdateTicketInput) => api<TicketDetail>(`/api/tickets/${ticketId}`, { method: "PATCH", body: patch }),
    onSuccess: (data) => {
      client.setQueryData(qk.ticket(ticketId), data);
      invalidateTickets(client);
    },
  });
}

export async function uploadFiles(files: File[]): Promise<UploadedFile[]> {
  const form = new FormData();
  for (const f of files) form.append("files", f, f.name);
  return api<UploadedFile[]>("/api/attachments", { method: "POST", body: form });
}
