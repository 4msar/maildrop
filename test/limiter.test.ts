// Hourly inbox creation limit (CreationLimiter Durable Object).

import { env } from "cloudflare:workers";
import { createExecutionContext, runDurableObjectAlarm, runInDurableObject, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CREATE_WINDOW_MS } from "../worker/lib/config";
import worker from "../worker/index";
import { DOMAIN, ORIGIN, api, createInbox } from "./helpers";

const limiter = (key: string) => env.CREATION_LIMITER.getByName(key);

describe("creation limiter", () => {
  it("allows 5 creations per hour, then refuses with a retry time", async () => {
    const l = limiter("203.0.113.1");
    for (let i = 4; i >= 0; i--) {
      expect(await l.consume(5, CREATE_WINDOW_MS)).toEqual({ ok: true, remaining: i });
    }
    const denied = await l.consume(5, CREATE_WINDOW_MS);
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.retryAfterMs).toBeGreaterThan(CREATE_WINDOW_MS - 60_000);
      expect(denied.retryAfterMs).toBeLessThanOrEqual(CREATE_WINDOW_MS);
    }
  });

  it("frees a slot once the oldest creation leaves the window", async () => {
    const l = limiter("203.0.113.2");
    for (let i = 0; i < 5; i++) await l.consume(5, CREATE_WINDOW_MS);
    await runInDurableObject(l, (_instance, state) => {
      // Age the oldest hit past the window.
      state.storage.sql.exec(`UPDATE hits SET at = ? WHERE rowid = 1`, Date.now() - CREATE_WINDOW_MS - 1);
    });
    expect((await l.consume(5, CREATE_WINDOW_MS)).ok).toBe(true);
    expect((await l.consume(5, CREATE_WINDOW_MS)).ok).toBe(false);
  });

  it("clears its storage on the alarm and keeps working afterwards", async () => {
    const l = limiter("203.0.113.3");
    for (let i = 0; i < 5; i++) await l.consume(5, CREATE_WINDOW_MS);
    expect(await runDurableObjectAlarm(l)).toBe(true);
    expect(await l.consume(5, CREATE_WINDOW_MS)).toEqual({ ok: true, remaining: 4 });
  });

  it("does not count opening an inbox that already exists", async () => {
    const ip = "203.0.113.4";
    const post = (username: string) =>
      api("/api/inboxes", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip },
        body: JSON.stringify({ username }),
      });
    expect((await post("limiter-reopen")).status).toBe(200);
    for (let i = 0; i < 3; i++) expect((await post("limiter-reopen")).status).toBe(200);
    // Only the first request created an inbox.
    expect(await limiter(ip).consume(1000, CREATE_WINDOW_MS)).toEqual({ ok: true, remaining: 998 });
    await createInbox(); // unrelated client, unaffected
  });
});

describe("shared TLS fingerprint", () => {
  const vars = { MAX_INBOXES_PER_HOUR: "3", SHARED_TLS_IP_THRESHOLD: "3", MAX_INBOXES_PER_HOUR_SHARED_TLS: "1" };

  async function create(ip: string, fingerprint?: string): Promise<number> {
    const ctx = createExecutionContext();
    const req = new Request<unknown, IncomingRequestCfProperties>(`https://${DOMAIN}/api/inboxes`, {
      method: "POST",
      headers: { origin: ORIGIN, "cf-connecting-ip": ip },
      cf: { tlsClientExtensionsSha1: fingerprint } as unknown as IncomingRequestCfProperties,
    });
    const res = await worker.fetch!(req, { ...env, ...vars } as unknown as Env, ctx);
    await waitOnExecutionContext(ctx);
    return res.status;
  }

  it("keeps the normal limit while few IPs share the fingerprint", async () => {
    for (const ip of ["198.51.100.1", "198.51.100.2"]) {
      for (let i = 0; i < 3; i++) expect(await create(ip, "few")).toBe(200);
      expect(await create(ip, "few")).toBe(429);
    }
  });

  it("lowers the per-IP limit once many IPs share it, without blocking new IPs", async () => {
    expect(await create("198.51.100.11", "many")).toBe(200);
    expect(await create("198.51.100.12", "many")).toBe(200);
    for (const ip of ["198.51.100.13", "198.51.100.14"]) {
      expect(await create(ip, "many")).toBe(200);
      expect(await create(ip, "many")).toBe(429);
    }
    expect(await create("198.51.100.11", "many")).toBe(429);
    // Other fingerprints, and requests without one, are unaffected.
    for (const [ip, fp] of [["198.51.100.15", "other"], ["198.51.100.16", undefined]] as const) {
      for (let i = 0; i < 3; i++) expect(await create(ip, fp)).toBe(200);
    }
  });

  it("counts different IPs within the window only", async () => {
    const l = limiter("tls:window");
    expect(await l.countIps("a", CREATE_WINDOW_MS)).toBe(1);
    expect(await l.countIps("a", CREATE_WINDOW_MS)).toBe(1);
    expect(await l.countIps("b", CREATE_WINDOW_MS)).toBe(2);
    await runInDurableObject(l, (_instance, state) => {
      state.storage.sql.exec(`UPDATE ips SET at = ? WHERE ip = 'a'`, Date.now() - CREATE_WINDOW_MS - 1);
    });
    expect(await l.countIps("b", CREATE_WINDOW_MS)).toBe(1);
  });

  it("reports when a slot frees under a lowered limit", async () => {
    const l = limiter("203.0.113.5");
    for (let i = 0; i < 3; i++) await l.consume(5, CREATE_WINDOW_MS);
    await runInDurableObject(l, (_instance, state) => {
      state.storage.sql.exec(`UPDATE hits SET at = at - 1800000 WHERE rowid = 1`);
    });
    const denied = await l.consume(1, CREATE_WINDOW_MS);
    expect(!denied.ok && denied.retryAfterMs).toBeGreaterThan(CREATE_WINDOW_MS - 60_000);
  });
});
