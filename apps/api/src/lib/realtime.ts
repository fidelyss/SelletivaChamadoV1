import { EventEmitter } from "node:events";
import pg from "pg";
import type { FastifyBaseLogger } from "fastify";
import { prisma } from "../db";
import { env } from "../env";

/**
 * Atualização em tempo real das abas: a API e o worker publicam via Postgres NOTIFY,
 * e a API repassa aos navegadores conectados por SSE (/api/events).
 */
const CHANNEL = "selletiva_tickets";

export interface RealtimeEvent {
  type: "ticket.created" | "ticket.updated" | "ticket.commented";
  ticketId: string;
  number: number;
  queueId: string;
  requesterId: string;
  /** comentários internos não são enviados ao solicitante */
  internal?: boolean;
}

export const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(0);

export async function publish(event: RealtimeEvent): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT pg_notify(${CHANNEL}, ${JSON.stringify(event)})`;
  } catch {
    // tempo real é "melhor esforço": nunca derruba a operação principal
  }
}

export async function startRealtimeListener(log: FastifyBaseLogger): Promise<() => Promise<void>> {
  let client: pg.Client | null = null;
  let stopped = false;

  const connect = async () => {
    if (stopped) return;
    client = new pg.Client({ connectionString: env.DATABASE_URL });
    client.on("notification", (msg) => {
      if (msg.channel !== CHANNEL || !msg.payload) return;
      try {
        realtimeBus.emit("event", JSON.parse(msg.payload) as RealtimeEvent);
      } catch {
        /* payload inválido */
      }
    });
    client.on("error", (err) => {
      log.warn({ err }, "Conexão LISTEN caiu; reconectando em 5s");
      client?.end().catch(() => {});
      setTimeout(() => void connect(), 5000);
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
    } catch (err) {
      log.warn({ err }, "Falha ao iniciar LISTEN; nova tentativa em 5s");
      setTimeout(() => void connect(), 5000);
    }
  };

  await connect();
  return async () => {
    stopped = true;
    await client?.end().catch(() => {});
  };
}
