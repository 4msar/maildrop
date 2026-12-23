// Turnstile on inbox creation, against a fake siteverify.

import { env } from "cloudflare:workers";
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { DOMAIN, ORIGIN } from "./helpers";

const KEYS = { TURNSTILE_SITE_KEY: "site-key", TURNSTILE_SECRET_KEY: "secret-key" };

async function call(path: string, init: RequestInit, vars: Partial<Env>) {
  const ctx = createExecutionContext();
  const req = new Request<unknown, IncomingRequestCfProperties>(`https://${DOMAIN}${path}`, init as RequestInit<IncomingRequestCfProperties>);
  const res = await worker.fetch!(req, { ...env, ...vars }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, body: (await res.json()) as any };
}

const create = (body: unknown, vars: Partial<Env> = KEYS) =>
  call(
    "/api/inboxes",
    { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) },
    vars,
  );

const siteverify = (result: unknown, status = 200) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(result, { status }));

afterEach(() => vi.restoreAllMocks());

describe("turnstile", () => {
  it("creates an inbox with a valid token of the maximum length", async () => {
    const fetch = siteverify({ success: true, action: "create-inbox" });
    const token = "t".repeat(2048);
    expect((await create({ username: "turnstile-ok", turnstileToken: token })).status).toBe(200);
    expect(fetch).toHaveBeenCalledOnce();
    expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toMatchObject({ secret: "secret-key", response: token });
  });

  it("refuses a missing or oversized token without calling siteverify", async () => {
    const fetch = siteverify({ success: true });
    for (const turnstileToken of [undefined, "", 42, "t".repeat(2049)]) {
      const { status, body } = await create({ username: "turnstile-missing", turnstileToken });
      expect([status, body.error]).toEqual([403, "challenge_failed"]);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect((await call("/api/inboxes/turnstile-missing", {}, KEYS)).status).toBe(404);
  });

  it("refuses rejected tokens and tokens for another action", async () => {
    siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect((await create({ turnstileToken: "used" })).status).toBe(403);
    siteverify({ success: true, action: "login" });
    expect((await create({ turnstileToken: "other" })).status).toBe(403);
  });

  it("answers 503 when verification is unavailable", async () => {
    siteverify({ success: false, "error-codes": ["invalid-input-secret"] }, 400);
    expect((await create({ turnstileToken: "x" })).body.error).toBe("challenge_unavailable");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    expect((await create({ turnstileToken: "x" })).status).toBe(503);
  });

  it("is on only when both keys are set, and publishes the site key", async () => {
    const siteKey = async (vars: Partial<Env>) => (await call("/api/config", {}, vars)).body.turnstileSiteKey;
    expect(await siteKey(KEYS)).toBe("site-key");
    for (const key of ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"] as const) {
      const partial = { [key]: KEYS[key] };
      expect(await siteKey(partial)).toBeNull();
      expect((await create({}, partial)).status).toBe(200);
    }
  });
});
