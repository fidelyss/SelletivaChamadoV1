import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { formatProtocol } from "@selletiva/shared";
import { invalidateTickets } from "./queries";
import type { Me } from "./types";

interface RealtimeEvent {
  type: "ticket.created" | "ticket.updated" | "ticket.commented";
  ticketId: string;
  number: number;
  queueId: string;
  requesterId: string;
}

/** Mantém listas e o chamado aberto atualizados via SSE (/api/events). */
export function useRealtime(me: Me | null | undefined, isStaff: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (!me || typeof EventSource === "undefined") return;
    const source = new EventSource("/api/events", { withCredentials: true });
    source.onmessage = (msg) => {
      let ev: RealtimeEvent;
      try {
        ev = JSON.parse(msg.data) as RealtimeEvent;
      } catch {
        return;
      }
      invalidateTickets(client, ev.ticketId);
      if (ev.type === "ticket.created" && isStaff && ev.requesterId !== me.id) {
        toast.info(`Novo chamado ${formatProtocol(ev.number)}`, {
          action: { label: "Abrir", onClick: () => window.location.assign(`/chamados/${ev.ticketId}`) },
        });
      }
    };
    return () => source.close();
  }, [me, isStaff, client]);
}
