import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Logo da Selletiva. Usa /brand/logo.svg (fundo claro) ou /brand/logo-dark.svg (fundo escuro)
 * quando os arquivos oficiais forem colocados em apps/web/public/brand/. Até lá, mostra o wordmark.
 */
const cache = new Map<string, boolean>();

function useAssetExists(src: string) {
  const [exists, setExists] = useState<boolean>(cache.get(src) ?? false);
  useEffect(() => {
    if (cache.has(src)) return;
    let alive = true;
    fetch(src, { method: "HEAD" })
      .then((r) => {
        const ok = r.ok && (r.headers.get("content-type") ?? "").includes("image");
        cache.set(src, ok);
        if (alive) setExists(ok);
      })
      .catch(() => cache.set(src, false));
    return () => {
      alive = false;
    };
  }, [src]);
  return exists;
}

export function BrandLogo({
  variant = "light",
  className,
  showProduct = true,
}: {
  /** "light" = sobre fundo claro; "dark" = sobre fundo escuro (barra lateral) */
  variant?: "light" | "dark";
  className?: string;
  showProduct?: boolean;
}) {
  const src = variant === "dark" ? "/brand/logo-dark.svg" : "/brand/logo.svg";
  const hasImage = useAssetExists(src);

  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      {hasImage ? (
        <img src={src} alt="Selletiva" className="h-7 w-auto" />
      ) : (
        <span className={cn("text-[19px] font-bold tracking-tight", variant === "dark" ? "text-white" : "text-primary")}>
          Selletiva
        </span>
      )}
      {showProduct && (
        <span className="rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-accent-fg uppercase">
          Chamados
        </span>
      )}
    </span>
  );
}
