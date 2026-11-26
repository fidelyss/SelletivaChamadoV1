import { useRef, useState } from "react";

/**
 * Renderiza HTML de e-mail (já sanitizado pela API) isolado em um iframe sem scripts.
 * allow-same-origin é necessário para as imagens coladas no e-mail (/api/attachments) usarem o cookie
 * de sessão; como allow-scripts NÃO é concedido, nenhum código do e-mail pode executar.
 */
export function HtmlFrame({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
    body{margin:0;padding:4px 2px;font:14px/1.55 Inter,"Segoe UI",Arial,sans-serif;color:#142033;background:transparent;word-break:break-word}
    img{max-width:100%;height:auto} table{max-width:100%} a{color:#0b3b6f}
    @media (prefers-color-scheme: dark){body{color:#e6edf6}a{color:#79aef0}}
  </style></head><body>${html}</body></html>`;

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={doc}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      className="w-full rounded-md border-0"
      style={{ height }}
      onLoad={() => {
        const body = ref.current?.contentDocument?.body;
        if (body) setHeight(Math.min(Math.max(body.scrollHeight + 12, 80), 1600));
      }}
    />
  );
}
