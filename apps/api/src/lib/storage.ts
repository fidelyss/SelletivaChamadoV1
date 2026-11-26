import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../env";

/**
 * Armazenamento local de anexos (volume Docker em produção).
 * Os arquivos recebem nome aleatório; o nome original fica só no banco.
 */
export interface StoredFile {
  storageKey: string;
  size: number;
  sha256: string;
}

function resolveKey(storageKey: string): string {
  const full = path.resolve(env.storageDir, storageKey);
  if (!full.startsWith(path.resolve(env.storageDir) + path.sep)) {
    throw new Error("Caminho de anexo inválido");
  }
  return full;
}

export async function saveBuffer(buffer: Buffer): Promise<StoredFile> {
  const now = new Date();
  const dir = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const storageKey = `${dir}/${randomUUID()}`;
  const full = resolveKey(storageKey);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buffer);
  return {
    storageKey,
    size: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  };
}

export async function openStream(storageKey: string) {
  const full = resolveKey(storageKey);
  await stat(full);
  return createReadStream(full);
}

export async function removeFile(storageKey: string): Promise<void> {
  await rm(resolveKey(storageKey), { force: true });
}
