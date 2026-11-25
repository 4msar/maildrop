import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile, turnstileEnabled } from "../worker/lib/turnstile";

const env = (extra: Partial<Env> = {}) =>
  ({ TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET: "real-secret", ...extra }) as Env;

function mockSiteverify(body: object) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(body));
}

afterEach(() => vi.restoreAllMocks());

describe("turnstile", () => {
  it("is enabled only with a secret", () => {
    expect(turnstileEnabled(env())).toBe(true);
    expect(turnstileEnabled(env({ TURNSTILE_SECRET: "" }))).toBe(false);
  });

  it("accepts a valid token for the right action and host", async () => {
    const spy = mockSiteverify({ success: true, action: "create_inbox", hostname: "mail.example.com" });
    expect(await verifyTurnstile(env(), "tok", "1.2.3.4", "mail.example.com")).toEqual({ ok: true });
    const body = spy.mock.calls[0][1]!.body as URLSearchParams;
    expect(body.get("response")).toBe("tok");
    expect(body.get("remoteip")).toBe("1.2.3.4");
  });

  it("rejects failed, wrong-action and wrong-host tokens", async () => {
    mockSiteverify({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyTurnstile(env(), "t", undefined, "mail.example.com")).toEqual({ ok: false, codes: ["timeout-or-duplicate"] });
    vi.restoreAllMocks();
    mockSiteverify({ success: true, action: "login", hostname: "mail.example.com" });
    expect((await verifyTurnstile(env(), "t", undefined, "mail.example.com")).ok).toBe(false);
    vi.restoreAllMocks();
    mockSiteverify({ success: true, action: "create_inbox", hostname: "evil.example" });
    expect((await verifyTurnstile(env(), "t", undefined, "mail.example.com")).ok).toBe(false);
  });

  it("uses TURNSTILE_HOSTNAMES when set", async () => {
    mockSiteverify({ success: true, action: "create_inbox", hostname: "a.example" });
    expect((await verifyTurnstile(env({ TURNSTILE_HOSTNAMES: "a.example, b.example" }), "t", undefined, "other")).ok).toBe(true);
  });

  it("fails closed when siteverify is unreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    expect(await verifyTurnstile(env(), "t", undefined, "h")).toEqual({ ok: false, codes: ["siteverify-unreachable"] });
  });
});
