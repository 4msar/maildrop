// Hourly inbox creation limit (CreationLimiter Durable Object).

import { env } from "cloudflare:workers";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CREATE_WINDOW_MS } from "../worker/lib/config";
import { api, createInbox } from "./helpers";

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
