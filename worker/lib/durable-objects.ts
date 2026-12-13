// Lists this Worker's Durable Object namespaces and their objects through the Cloudflare API,
// so the admin cleanup can reach objects no inbox or registry entry points to.
//
// Only active when ACCOUNT_ID and CF_TOKEN are set. CF_TOKEN then also needs the
// "Account > Workers Scripts > Read" permission.

const API_BASE = "https://api.cloudflare.com/client/v4";
const NAMESPACE_PAGE = 100;
const OBJECT_PAGE = 10000;

export type DoBinding = "INBOX" | "REGISTRY" | "CREATION_LIMITER";

/** Durable Object class name -> its binding in wrangler.jsonc. */
const BINDING_BY_CLASS: Record<string, DoBinding> = {
  InboxDurableObject: "INBOX",
  InboxRegistry: "REGISTRY",
  CreationLimiter: "CREATION_LIMITER",
};

export interface DoApiConfig {
  accountId: string;
  token: string;
  scriptName: string;
}

export interface DoObjectRef {
  binding: DoBinding;
  id: string;
}

interface ApiEnvelope<T> {
  success: boolean;
  result: T;
  errors?: Array<{ code: number; message: string }>;
  result_info?: { cursor?: string; count?: number };
}

export class DoApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "DoApiError";
  }
}

export function getDoApiConfig(env: Env): DoApiConfig | null {
  const accountId = env.ACCOUNT_ID?.trim();
  const token = env.CF_TOKEN?.trim();
  if (!accountId || !token) return null;
  return { accountId, token, scriptName: env.EMAIL_WORKER_NAME?.trim() || "maildrop" };
}

async function call<T>(cfg: DoApiConfig, path: string): Promise<ApiEnvelope<T>> {
  const res = await fetch(`${API_BASE}/accounts/${encodeURIComponent(cfg.accountId)}/workers/durable_objects${path}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
  });
  let body: ApiEnvelope<T> | null = null;
  try {
    body = (await res.json()) as ApiEnvelope<T>;
  } catch {
    // Non-JSON error page.
  }
  if (!res.ok || !body?.success) {
    const detail = body?.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") || `HTTP ${res.status}`;
    throw new DoApiError(res.status, `Durable Objects API failed (${detail})`);
  }
  return body;
}

async function listNamespaces(cfg: DoApiConfig): Promise<Array<{ id: string; binding: DoBinding }>> {
  const out: Array<{ id: string; binding: DoBinding }> = [];
  for (let page = 1; ; page++) {
    const { result } = await call<Array<{ id: string; script?: string; class?: string }>>(
      cfg,
      `/namespaces?page=${page}&per_page=${NAMESPACE_PAGE}`,
    );
    for (const ns of result) {
      const binding = ns.class ? BINDING_BY_CLASS[ns.class] : undefined;
      if (binding && ns.script === cfg.scriptName) out.push({ id: ns.id, binding });
    }
    if (result.length < NAMESPACE_PAGE) return out;
  }
}

/** Every object with stored data in this Worker's Durable Object namespaces. */
export async function listStoredObjects(cfg: DoApiConfig): Promise<DoObjectRef[]> {
  const out: DoObjectRef[] = [];
  for (const ns of await listNamespaces(cfg)) {
    let cursor: string | undefined;
    do {
      const query = `limit=${OBJECT_PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const { result, result_info } = await call<Array<{ id: string; hasStoredData?: boolean }>>(
        cfg,
        `/namespaces/${encodeURIComponent(ns.id)}/objects?${query}`,
      );
      for (const obj of result) if (obj.hasStoredData !== false) out.push({ binding: ns.binding, id: obj.id });
      cursor = result.length > 0 ? result_info?.cursor || undefined : undefined;
    } while (cursor);
  }
  return out;
}
