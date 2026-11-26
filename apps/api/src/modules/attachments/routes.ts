import path from "node:path";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { isAllowedAttachment, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE } from "@selletiva/shared";
import { prisma } from "../../db";
import { isStaff, requireUser } from "../../auth/session";
import { badRequest, notFound } from "../../lib/errors";
import { openStream, saveBuffer } from "../../lib/storage";

const EXT_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".log": "text/plain",
  ".csv": "text/csv",
  ".zip": "application/zip",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".msg": "application/vnd.ms-outlook",
  ".eml": "message/rfc822",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

/** Usa a extensão quando o navegador/cliente de e-mail manda um tipo genérico. */
export function resolveMime(declared: string | undefined, fileName: string): string {
  const d = (declared ?? "").toLowerCase().split(";")[0]!.trim();
  if (d && d !== "application/octet-stream") return d;
  return EXT_MIME[path.extname(fileName).toLowerCase()] ?? "application/octet-stream";
}

export function sanitizeFileName(name: string): string {
  const base = path.basename(name || "arquivo").replace(/[\u0000-\u001f<>:"/\\|?*]+/g, "_").trim();
  return base.slice(0, 180) || "arquivo";
}

const INLINE_TYPES = /^(image\/(png|jpeg|gif|webp|bmp)|application\/pdf|text\/plain|video\/(mp4|webm))$/;

export const attachmentRoutes: FastifyPluginAsyncZod = async (app) => {
  /** Upload antecipado: o front envia os arquivos e depois referencia os ids no chamado/comentário. */
  app.post("/", async (req, reply) => {
    const user = requireUser(req);
    if (!req.isMultipart()) throw badRequest("Envie os arquivos como multipart/form-data");

    const saved: { id: string; fileName: string; mimeType: string; size: number }[] = [];
    const parts = req.files({ limits: { fileSize: MAX_ATTACHMENT_BYTES, files: MAX_ATTACHMENTS_PER_MESSAGE } });
    for await (const part of parts) {
      const fileName = sanitizeFileName(part.filename);
      const mimeType = resolveMime(part.mimetype, fileName);
      if (!isAllowedAttachment(mimeType)) {
        part.file.resume();
        throw badRequest(`Tipo de arquivo não permitido: ${fileName}`);
      }
      let buffer: Buffer;
      try {
        buffer = await part.toBuffer();
      } catch {
        throw badRequest(`"${fileName}" passa do limite de ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`);
      }
      if (buffer.length === 0) throw badRequest(`"${fileName}" está vazio`);
      const stored = await saveBuffer(buffer);
      const att = await prisma.attachment.create({
        data: { uploaderId: user.id, fileName, mimeType, ...stored },
        select: { id: true, fileName: true, mimeType: true, size: true },
      });
      saved.push(att);
    }
    reply.code(201);
    return saved;
  });

  app.get(
    "/:id",
    {
      schema: {
        params: z.object({ id: z.string() }),
        querystring: z.object({ download: z.string().optional() }),
      },
    },
    async (req, reply) => {
      const user = requireUser(req);
      const att = await prisma.attachment.findUnique({
        where: { id: req.params.id },
        include: { ticket: { select: { requesterId: true } }, comment: { select: { internal: true } } },
      });
      if (!att) throw notFound("Anexo não encontrado");
      const allowed =
        isStaff(user) ||
        att.uploaderId === user.id ||
        (att.ticket?.requesterId === user.id && !att.comment?.internal);
      if (!allowed) throw notFound("Anexo não encontrado");

      const inline = !req.query.download && INLINE_TYPES.test(att.mimeType);
      const encoded = encodeURIComponent(att.fileName);
      reply
        .header("Content-Type", att.mimeType)
        .header("Content-Length", String(att.size))
        .header("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`)
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox")
        .header("Cache-Control", "private, max-age=3600");
      return reply.send(await openStream(att.storageKey));
    },
  );
};
