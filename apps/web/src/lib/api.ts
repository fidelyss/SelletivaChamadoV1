export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public issues?: { path: string; message: string }[],
    public details?: { missing?: string[] } & Record<string, unknown>,
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
}

export function buildUrl(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const isForm = opts.body instanceof FormData;
  const hasBody = opts.body !== undefined;
  const res = await fetch(buildUrl(path, opts.query), {
    method: opts.method ?? (hasBody ? "POST" : "GET"),
    credentials: "include",
    headers: hasBody && !isForm ? { "Content-Type": "application/json" } : undefined,
    body: isForm ? (opts.body as FormData) : hasBody ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });

  const contentType = res.headers.get("content-type") ?? "";
  const data: unknown = contentType.includes("application/json") ? await res.json().catch(() => null) : await res.text();

  if (!res.ok) {
    const d = (data && typeof data === "object" ? data : {}) as {
      message?: string;
      issues?: { path: string; message: string }[];
      details?: ApiError["details"];
    };
    const fallback = res.status >= 500 ? "Erro no servidor. Tente novamente." : "Não foi possível concluir a ação.";
    throw new ApiError(res.status, d.message ?? fallback, d.issues, d.details);
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.issues?.length) return `${err.message}: ${err.issues.map((i) => i.message).join("; ")}`;
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return "Erro inesperado";
}
