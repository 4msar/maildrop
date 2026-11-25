// Cloudflare Turnstile server-side verification. Tokens are single-use and verified only
// here (browser -> Worker -> siteverify), never from the browser.

export const TURNSTILE_ACTION = "create_inbox";
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Turnstile is enforced only when both the site key and the secret are configured. */
export function turnstileEnabled(env: Env): boolean {
  return Boolean(env.TURNSTILE_SITE_KEY?.trim() && env.TURNSTILE_SECRET?.trim());
}

export type TurnstileResult = { ok: true } | { ok: false; codes: string[] };

interface SiteverifyResponse {
  success: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
}

export async function verifyTurnstile(
  env: Env,
  token: string,
  remoteIp: string | undefined,
  requestHostname: string,
): Promise<TurnstileResult> {
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET!.trim(), response: token });
  if (remoteIp) form.set("remoteip", remoteIp);

  let data: SiteverifyResponse;
  try {
    const res = await fetch(SITEVERIFY_URL, { method: "POST", body: form, signal: AbortSignal.timeout(10_000) });
    data = await res.json();
  } catch {
    return { ok: false, codes: ["siteverify-unreachable"] };
  }
  if (!data.success) return { ok: false, codes: data["error-codes"] ?? [] };
  if (data.action !== TURNSTILE_ACTION) return { ok: false, codes: ["action-mismatch"] };

  const allowed = (env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const hostnames = allowed.length ? allowed : [requestHostname.toLowerCase()];
  // Cloudflare's test secrets answer with hostname "example.com"; accept only that pairing.
  const testSecret = env.TURNSTILE_SECRET!.trim().startsWith("1x0000000000000000000000000000000");
  if (!testSecret && !hostnames.includes((data.hostname ?? "").toLowerCase())) {
    return { ok: false, codes: ["hostname-mismatch"] };
  }
  return { ok: true };
}
