import { Camera, Download, FileText, ImagePlus, Paperclip, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { isAllowedAttachment, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE } from "@selletiva/shared";
import { errorMessage } from "@/lib/api";
import { uploadFiles } from "@/lib/queries";
import type { AttachmentInfo, UploadedFile } from "@/lib/types";
import { cn, formatBytes, isImage } from "@/lib/utils";
import { Button, Modal, Spinner } from "./ui";

const canCapture = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Captura um quadro da tela/janela escolhida pelo usuário e devolve um PNG. */
async function captureScreen(): Promise<File | null> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((r) => setTimeout(r, 350)); // dá tempo do primeiro quadro renderizar
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
    return blob ? new File([blob], `captura-de-tela-${stamp()}.png`, { type: "image/png" }) : null;
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export function AttachmentUploader({
  files,
  setFiles,
  compact,
  globalPaste,
}: {
  files: UploadedFile[];
  setFiles: Dispatch<SetStateAction<UploadedFile[]>>;
  /** Versão compacta para a caixa de resposta */
  compact?: boolean;
  /** Escuta Ctrl+V na página inteira (wizard de abertura) */
  globalPaste?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);

  const upload = useCallback(
    async (list: File[]) => {
      if (!list.length) return;
      const valid: File[] = [];
      for (const f of list) {
        if (f.size > MAX_ATTACHMENT_BYTES) toast.error(`"${f.name}" passa de ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`);
        else if (f.type && !isAllowedAttachment(f.type)) toast.error(`Tipo de arquivo não permitido: ${f.name}`);
        else valid.push(f);
      }
      const room = MAX_ATTACHMENTS_PER_MESSAGE - files.length;
      if (valid.length > room) toast.error(`Máximo de ${MAX_ATTACHMENTS_PER_MESSAGE} anexos por envio`);
      const batch = valid.slice(0, Math.max(0, room));
      if (!batch.length) return;
      setUploading((n) => n + batch.length);
      try {
        const saved = await uploadFiles(batch);
        setFiles((prev) => [...prev, ...saved]);
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        setUploading((n) => n - batch.length);
      }
    },
    [files.length, setFiles],
  );

  const onPaste = useCallback(
    (e: ClipboardEvent | React.ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.files ?? []);
      if (!items.length) return;
      e.preventDefault();
      const renamed = items.map((f) =>
        f.type.startsWith("image/") && (!f.name || f.name === "image.png")
          ? new File([f], `print-${stamp()}.png`, { type: f.type })
          : f,
      );
      toast.info(renamed.length > 1 ? `${renamed.length} arquivos colados` : "Print colado");
      void upload(renamed);
    },
    [upload],
  );

  useEffect(() => {
    if (!globalPaste) return;
    const handler = (e: ClipboardEvent) => onPaste(e);
    window.addEventListener("paste", handler);
    return () => window.removeEventListener("paste", handler);
  }, [globalPaste, onPaste]);

  const doCapture = async () => {
    try {
      const file = await captureScreen();
      if (file) await upload([file]);
    } catch (err) {
      if ((err as DOMException)?.name !== "NotAllowedError") toast.error("Não foi possível capturar a tela");
    }
  };

  const remove = (id: string) => setFiles((prev) => prev.filter((f) => f.id !== id));

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void upload(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      {compact ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => inputRef.current?.click()}>
            <Paperclip className="size-4" /> Anexar
          </Button>
          {canCapture && (
            <Button size="sm" variant="ghost" onClick={() => void doCapture()}>
              <Camera className="size-4" /> Capturar tela
            </Button>
          )}
          <span className="text-xs text-subtle">ou cole um print (Ctrl+V)</span>
          {uploading > 0 && <Spinner className="size-4" />}
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void upload(Array.from(e.dataTransfer.files));
          }}
          onPaste={globalPaste ? undefined : onPaste}
          className={cn(
            "rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors",
            dragging ? "border-primary bg-primary-soft" : "border-border-strong bg-surface-2",
          )}
        >
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
            <ImagePlus className="size-6" />
          </div>
          <p className="font-medium">Arraste arquivos aqui ou cole um print com <kbd className="rounded border border-border-strong bg-surface px-1.5 text-xs">Ctrl</kbd>+<kbd className="rounded border border-border-strong bg-surface px-1.5 text-xs">V</kbd></p>
          <p className="mt-1 text-sm text-muted">Prints de tela, PDFs, planilhas, vídeos curtos — até {MAX_ATTACHMENT_BYTES / 1024 / 1024} MB cada</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => inputRef.current?.click()}>
              <Upload className="size-4" /> Escolher arquivos
            </Button>
            {canCapture && (
              <Button variant="secondary" onClick={() => void doCapture()}>
                <Camera className="size-4" /> Capturar tela
              </Button>
            )}
          </div>
          {uploading > 0 && (
            <p className="mt-3 inline-flex items-center gap-2 text-sm text-muted">
              <Spinner className="size-4" /> Enviando {uploading} arquivo(s)…
            </p>
          )}
        </div>
      )}

      {files.length > 0 && (
        <ul className={cn("grid gap-2", compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
          {files.map((f) => (
            <li key={f.id} className="group relative overflow-hidden rounded-lg border border-border bg-surface">
              {isImage(f.mimeType) ? (
                <img src={`/api/attachments/${f.id}`} alt={f.fileName} className="h-24 w-full object-cover" />
              ) : (
                <div className="flex h-24 items-center justify-center bg-surface-2 text-subtle">
                  <FileText className="size-8" />
                </div>
              )}
              <div className="px-2 py-1.5">
                <p className="truncate text-xs font-medium" title={f.fileName}>
                  {f.fileName}
                </p>
                <p className="text-[11px] text-subtle">{formatBytes(f.size)}</p>
              </div>
              <button
                type="button"
                onClick={() => remove(f.id)}
                className="absolute top-1.5 right-1.5 rounded-full bg-black/55 p-1 text-white opacity-90 hover:bg-black/75"
                aria-label={`Remover ${f.fileName}`}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Exibe anexos de um chamado/comentário: galeria de imagens com ampliação + lista de arquivos. */
export function AttachmentGallery({ items, className }: { items: AttachmentInfo[]; className?: string }) {
  const [preview, setPreview] = useState<AttachmentInfo | null>(null);
  if (!items.length) return null;
  const images = items.filter((a) => isImage(a.mimeType));
  const others = items.filter((a) => !isImage(a.mimeType));

  return (
    <div className={cn("space-y-2", className)}>
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setPreview(a)}
              className={cn(
                "overflow-hidden rounded-md border border-border bg-surface-2 hover:ring-2 hover:ring-primary/30",
                a.isInline ? "h-14 w-20" : "h-24 w-36",
              )}
              title={a.fileName}
            >
              <img src={`/api/attachments/${a.id}`} alt={a.fileName} loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {others.map((a) => (
            <li key={a.id}>
              <a
                href={`/api/attachments/${a.id}?download=1`}
                className="inline-flex max-w-72 items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[13px] hover:bg-surface-2"
              >
                <FileText className="size-4 shrink-0 text-primary" />
                <span className="truncate">{a.fileName}</span>
                <span className="shrink-0 text-xs text-subtle">{formatBytes(a.size)}</span>
                <Download className="size-3.5 shrink-0 text-subtle" />
              </a>
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.fileName ?? ""} size="xl"
        footer={
          preview && (
            <a href={`/api/attachments/${preview.id}?download=1`} className="inline-flex items-center gap-2 text-sm font-medium text-primary">
              <Download className="size-4" /> Baixar
            </a>
          )
        }
      >
        {preview && <img src={`/api/attachments/${preview.id}`} alt={preview.fileName} className="mx-auto max-h-[70vh] w-auto" />}
      </Modal>
    </div>
  );
}

