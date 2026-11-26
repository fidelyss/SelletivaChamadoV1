import { buildAliasIndex } from "@selletiva/shared";
import { prisma } from "../../db";

let cache: { index: Map<string, string>; defaultQueueId: string | null; at: number } | null = null;

/** Índice alias -> fila (cache de 30s; invalidado ao salvar filas no admin). */
export async function getRouting() {
  if (cache && Date.now() - cache.at < 30_000) return cache;
  const queues = await prisma.queue.findMany({
    where: { active: true },
    include: { aliases: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const index = buildAliasIndex(
    queues
      .filter((q) => !q.isDefault)
      .map((q) => ({ id: q.id, key: q.key, aliases: q.aliases.map((a) => a.alias) })),
  );
  const defaultQueueId = queues.find((q) => q.isDefault)?.id ?? queues[0]?.id ?? null;
  cache = { index, defaultQueueId, at: Date.now() };
  return cache;
}

export function invalidateRouting() {
  cache = null;
}
