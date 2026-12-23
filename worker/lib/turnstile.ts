// Turnstile verification for inbox creation. Off unless both keys are configured.

import { TURNSTILE_ACTION } from "../../shared/api-types";
import { errorFields, log } from "./log";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5_000;
const MAX_TOKEN_LENGTH = 2048;

/** Error codes caused by the visitor's token; any other code is a fault on our side or Cloudflare's. */
const TOKEN_ERRORS = new Set(["missing-input-response", "invalid-input-response", "timeout-or-duplicate"]);

export type TurnstileResult = "ok" | "rejected" | "unavailable";

export function turnstileKeys(env: Env): { siteKey: string; secret: string } | null {
  const siteKey = env.TURNSTILE_SITE_KEY?.trim();
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (siteKey && secret) return { siteKey, secret };
  if (siteKey || secret) log("error", "turnstile.misconfigured", { missing: siteKey ? "TURNSTILE_SECRET_KEY" : "TURNSTILE_SITE_KEY" });
  return null;
}

export async function verifyTurnstile(secret: string, token: unknown, remoteIp?: string): Promise<TurnstileResult> {
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN_LENGTH) return "rejected";
  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, remoteip: remoteIp }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result = await res.json<{ success: boolean; action?: string; "error-codes"?: string[] }>();
    if (result.success === true) {
      // Cloudflare's test keys return no action.
      return !result.action || result.action === TURNSTILE_ACTION ? "ok" : "rejected";
    }
    const codes = result["error-codes"] ?? [];
    if (codes.length > 0 && codes.every((code) => TOKEN_ERRORS.has(code))) return "rejected";
    log("error", "turnstile.verify_failed", { status: res.status, codes });
  } catch (err) {
    log("error", "turnstile.verify_failed", errorFields(err));
  }
  return "unavailable";
}
